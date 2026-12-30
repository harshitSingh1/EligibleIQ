import {test} from 'node:test'
import assert from 'node:assert/strict'
import {publicActivity,tally,reactions,parseMission} from './social'
test('one current vote per member',()=>{
 const a={voteDay:'today',vote:reactions[0]}
 assert.deepEqual(tally({a},'today'),[1,0,0,0,0])
 a.vote=reactions[4]
 assert.deepEqual(tally({a},'today'),[0,0,0,0,1])
 assert.deepEqual(tally({a},'tomorrow'),[0,0,0,0,0])
})
test('note expiration and daily status reset',()=>{
 const a={note:'hi',until:500,status:'Completed for today',statusDay:'today'}
 assert.equal(publicActivity(a,'today',499,true).note,'hi')
 assert.equal(publicActivity(a,'today',500,true).note,'')
 assert.equal(publicActivity(a,'tomorrow',501,true).status,'Online')
})
test('mission links and lists',()=>{
 const input={heading:'Search',paragraph:'',bullets:'one\ntwo',links:'https://leetcode.com/quest/'}
 assert.deepEqual(parseMission(input)?.bullets,['one','two'])
 assert.equal(parseMission({...input,links:'javascript:alert(1)'}),null)
 assert.equal(parseMission({...input,heading:' '}),null)
})

test('single-field missions preserve formatting and validate links',()=>{
 const body='# Practice\n- **Solve** [one task](https://leetcode.com/quest/)'
 assert.equal(parseMission({body})?.body,body)
 assert.equal(parseMission({body:'http://example.org'}),null)
 assert.equal(parseMission({body:'https://example.org\n'.repeat(6)}),null)
 assert.equal(parseMission({body:'   '}),null)
})

test('daily reminders are optional and fit a goal',()=>{
 const body='Practice'
 assert.equal(parseMission({body,ask:'  Ready? '})?.ask,'Ready?')
 assert.equal(parseMission({body,ask:'  '})?.ask,undefined)
 assert.equal(parseMission({body,ask:'x'.repeat(181)}),null)
 assert.equal(parseMission({body,ask:'one\ntwo'}),null)
})
