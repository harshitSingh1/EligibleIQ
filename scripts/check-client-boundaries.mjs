// Static transitive import guard. No application modules are executed.
import ts from 'typescript';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { resolve, relative, dirname, sep } from 'node:path';
import { isBuiltin } from 'node:module';

const root = process.cwd();
const extensions = /\.[cm]?[jt]sx?$/;
const ignored = new Set(['node_modules', '.next', '.git', '.aistudio', 'coverage', 'dist', '__tests__', 'tests', 'docs', 'public', 'scripts', 'supabase']);
function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    if (ignored.has(entry.name) || entry.name.startsWith('.')) return [];
    const path = resolve(dir, entry.name);
    return entry.isDirectory() ? walk(path) : extensions.test(entry.name) && !/\.(test|spec|d)\.[cm]?[jt]sx?$/.test(entry.name) ? [path] : [];
  });
}
const files = walk(root);
const parsed = new Map();
function parse(file) {
  if (!parsed.has(file)) parsed.set(file, ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true));
  return parsed.get(file);
}
function clientRoot(file) {
  for (const node of parse(file).statements) {
    if (!ts.isExpressionStatement(node) || !ts.isStringLiteral(node.expression)) break;
    if (node.expression.text === 'use client') return true;
  }
  return false;
}
function dependencies(file) {
  const result = new Set();
  function visit(node) {
    if (ts.isImportDeclaration(node)) {
      const clause = node.importClause;
      const bindings = clause?.namedBindings;
      const onlyTypes = clause?.isTypeOnly || (clause && !clause.name && bindings && ts.isNamedImports(bindings) && bindings.elements.length > 0 && bindings.elements.every(e => e.isTypeOnly));
      if (!onlyTypes && ts.isStringLiteral(node.moduleSpecifier)) result.add(node.moduleSpecifier.text);
    } else if (ts.isExportDeclaration(node) && !node.isTypeOnly && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      const clause = node.exportClause;
      if (!(clause && ts.isNamedExports(clause) && clause.elements.length > 0 && clause.elements.every(e => e.isTypeOnly))) result.add(node.moduleSpecifier.text);
    } else if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) {
      const arg = node.arguments[0];
      if (arg && ts.isStringLiteralLike(arg)) result.add(arg.text);
    }
    ts.forEachChild(node, visit);
  }
  visit(parse(file));
  return result;
}
function local(file, spec) {
  const base = spec.startsWith('@/') ? resolve(root, spec.slice(2)) : spec.startsWith('.') ? resolve(dirname(file), spec) : null;
  if (!base) return null;
  for (const candidate of [base, ...['.ts','.tsx','.js','.jsx','.mts','.mjs','.cts','.cjs'].map(ext => base + ext), ...['index.ts','index.tsx','index.js','index.jsx','index.mjs'].map(name => resolve(base, name))]) {
    if (existsSync(candidate) && statSync(candidate).isFile() && extensions.test(candidate) && !candidate.endsWith('.d.ts')) return candidate;
  }
  return null;
}
const display = file => relative(root, file).split(sep).join('/');
const forbidden = spec => isBuiltin(spec) || /^(server-only|firebase-admin|@electric-sql\/pglite|next\/server)(\/|$)/.test(spec);
const violations = new Set();
const visited = new Set();
function inspect(file, chain) {
  if (visited.has(file)) return;
  visited.add(file);
  for (const spec of dependencies(file)) {
    const trace = [...chain, spec];
    if (forbidden(spec)) {
      violations.add(trace.join(' -> '));
      continue;
    }
    const target = local(file, spec);
    if (!target) continue;
    const path = display(target);
    // Server actions are not treated as ordinary client modules; review separately.
    const first = parse(target).statements[0];
    if (first && ts.isExpressionStatement(first) && ts.isStringLiteral(first.expression) && first.expression.text === 'use server') continue;
    if (/^lib\/(backend|database)\/index\.[cm]?[jt]sx?$/.test(path) || /^app\/api\//.test(path)) {
      violations.add(trace.join(' -> '));
      continue;
    }
    inspect(target, [...chain, path]);
  }
}
const roots = files.filter(clientRoot);
for (const file of roots) inspect(file, [display(file)]);
console.log(`Client boundary scan: ${roots.length} roots, ${visited.size} reachable modules.`);
if (violations.size) {
  for (const violation of violations) console.error(violation);
  process.exitCode = 1;
} else console.log('No forbidden static client imports found.');
