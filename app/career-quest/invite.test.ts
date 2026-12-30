import {test} from 'node:test'
import assert from 'node:assert/strict'
import {shortCode,normalizeInvite} from './invite'

test('challenge links and short codes agree',()=>{
 const token='abcd12345678'+'a'.repeat(20)
 const code=shortCode(token)
 for(const input of [code,code.toLowerCase(),' join.'+code+' ','https://example.org/career-quest#'+code,'https://example.org/career-quest#join.'+code])
  assert.equal(normalizeInvite(input),'ABCD12345678')
 const legacy='b'.repeat(32)+'.'+token
 assert.equal(normalizeInvite('#'+legacy),legacy)
 for(const invalid of ['','join.','challenge',code+'1','abcd.1234'])assert.equal(normalizeInvite(invalid),'')
})
