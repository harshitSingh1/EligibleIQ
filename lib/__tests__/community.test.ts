import {describe,expect,test} from 'bun:test';
import {approved,content,type Entry} from '../community';

const post={title:'My first interview',topic:'First job',body:'I sent a link to my working demo.',id:'1',date:1};
const entry:Entry={...post,original:'private source',originalTitle:'first draft',consent:true,status:'Published',version:2};
describe('Community publishing',()=>{
  test('public data excludes draft history and personal metadata',()=>{
    const privateRow={...entry,owner:'student-id',reviewer:'staff-id'};
    expect(approved(privateRow)).toEqual(post);
  });
  test('never exposes private or unapproved posts',()=>{
    expect(approved({...entry,consent:false})).toBeNull();
    expect(approved({...entry,status:'Pending'})).toBeNull();
    expect(approved({...entry,status:'Reviewed'})).toBeNull();
  });
  test('validates trimmed text and accepts only editable fields',()=>{
    expect(content(entry)).toEqual({title:post.title,body:post.body});
    expect(content({...entry,title:'   '})).toBeNull();
    expect(content({...entry,body:'x'.repeat(3001)})).toBeNull();
  });
});
