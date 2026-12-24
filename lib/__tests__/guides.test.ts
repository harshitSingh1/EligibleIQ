import {expect,test} from 'bun:test';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {draft,guides} from '../guides';
import {labs} from '../guide-labs';
import GuideReader from '@/components/GuideReader';
import Playbooks from '@/components/Playbooks';

test('six distinct community links each lead to a complete guide',()=>{
  expect(new Set(guides.map(g=>g.slug)).size).toBe(6);
  const menu=renderToStaticMarkup(createElement(Playbooks));
  guides.forEach((g,index)=>{
    expect(menu).toContain('/community/'+g.slug);
    const html=renderToStaticMarkup(createElement(GuideReader,{index}));
    expect(html).toContain('id="workshop"');
    expect(html).toContain('Final challenge');
    expect(html).toContain('svg');
    const lab=labs[g.slug];
    expect(lab.samples).toHaveLength(3);
    expect(lab.notes.length).toBeGreaterThanOrEqual(3);
    for(const [name] of lab.samples)expect(html).toContain(name);
    for(const [,link] of lab.links)expect(html).toContain(link);
    expect(html.includes('Copy template')).toBe(['resume','cold-email'].includes(g.slug));
    expect(g.choices[g.answer]).toBeTruthy();
    const result=draft(index,['alpha','beta','gamma']);
    for(const val of ['alpha','beta','gamma'])expect(result).toContain(val);
    expect(draft(index,[])).not.toContain('undefined');
  });
});
