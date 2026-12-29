import {describe,test} from 'node:test'
import assert from 'node:assert/strict'
import {goals,tracks,questions,period,plan,question,type State} from './plan'
import ideas from './ideas.json'
import {quotes} from './quotes'
describe('Career Quest',()=>{
 test('every goal and stage returns exactly five prompts, with feedback for either branch',()=>{
  for(const stage of tracks)for(const goal of goals)for(const tech of [false,true]){
   const s={stage,tech,activeDays:5,answers:[goal,'10','0','No','Yes']} as State
   assert.equal(questions(s).length,3)
   for(let step=0;step<5;step++){
    assert.ok(question({...s,step}).title)
    assert.ok(question({...s,step}).feedback)
   }
   if(!tech)assert.ok(!plan(goal,false).includes('Coding'))
  }
 })
 test('applications determine whether to ask about responses',()=>{
  const s={stage:'Fresher',answers:['First job','5','0']} as State
  assert.deepEqual(questions(s)[1],'project')
  s.answers[2]='3'
  assert.deepEqual(questions(s)[1],'replies')
 })
 test('calendar periods handle year boundaries and leap days',()=>{
  assert.deepEqual(period('Quarter',-1,new Date(2026,0,1)),['2025-10-01','2026-01-01'])
  assert.deepEqual(period('Month',0,new Date(2024,1,29)),['2024-02-01','2024-03-01'])
  assert.deepEqual(period('Year',0,new Date(2026,11,31)),['2026-01-01','2027-01-01'])
  assert.deepEqual(period('Week',0,new Date(2027,0,1)),['2026-12-28','2027-01-04'])
 })
 test('content pools are populated',()=>{
  assert.equal(ideas.length,200)
  assert.deepEqual(new Set(quotes).size,100)
 })
})
