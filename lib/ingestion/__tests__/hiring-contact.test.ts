import {expect,test} from 'bun:test';
import {hiringContact,pages,readPage} from '../hiring-contact';

test('only a single explicit recruiting invitation qualifies',()=>{
  expect(hiringContact('Send your CV to jobs@example.org.')).toBe('jobs@example.org');
  for(const v of ['Do not send your CV to jobs@example.org','For accommodations email your resume to careers@example.org','Contact jobs@example.org','Send your CV to person@example.org','Email your resume to hr@gmail.com','Email your CV to jobs@example.org or send your CV to careers@example.org']){
    expect(hiringContact(v)).toBeUndefined();
  }
});
test('direct openings require current evidence and distinct role identifiers',()=>{
  const p=pages[1];
  const page=p.roles.map(([title,evidence])=>'<div>Hiring now <h2>'+title+'</h2> Internship '+evidence+' <a href="mailto:'+p.email+'">Apply</a></div>').join('');
  const rows=readPage(p,page,1);
  expect(new Set(rows.map(o=>o.id)).size).toBe(4);
  expect(readPage(p,'Closed positions '+page,1)).toHaveLength(0);
  expect(readPage(p,page.replaceAll(p.email,'other@example.com'),1)).toHaveLength(0);
});
