import {describe,test} from 'node:test'
import assert from 'node:assert/strict'
import {goals,tracks,questions,period,plan,question,type State} from './plan'
import ideas from './ideas.json'
describe('Career Quest',()=>{
 test('stage first, then four prompts with immediate feedback',()=>{
  for(const stage of tracks)for(const goal of goals)for(const tech of [false,true]){
   for(const value of ['Yes','No']){
    const s={stage,tech,activeDays:5,answers:[goal,'10',value,value,value,value]} as State
    assert.equal(questions(s).length,4)
    for(let step=0;step<5;step++){
     assert.ok(question({...s,step}).title)
     assert.ok(question({...s,step}).feedback)
    }
    if(!tech)assert.ok(!plan(goal,false).includes('Coding'))
   }
  }
 })
 test('student keeps every topic and early careers get daily application counts',()=>{
  assert.deepEqual(questions({stage:'Student'} as State),['course','project','event','dsa'])
  for(const stage of tracks.slice(1)){
   const s={stage,answers:['First job','7','0','0','0','0']} as State
   const step=questions(s).findIndex(x=>x==='applied')+1
   assert.ok(question({...s,step}).numeric)
   assert.equal(question({...s,step}).positive,false)
  }
 })
 test('calendar periods handle year boundaries and leap days',()=>{
  assert.deepEqual(period('Quarter',-1,new Date(2026,0,1)),['2025-10-01','2026-01-01'])
  assert.deepEqual(period('Month',0,new Date(2024,1,29)),['2024-02-01','2024-03-01'])
  assert.deepEqual(period('Year',0,new Date(2026,11,31)),['2026-01-01','2027-01-01'])
  assert.deepEqual(period('Week',0,new Date(2027,0,1)),['2026-12-28','2027-01-04'])
 })
 test('project briefs are complete',()=>{
  assert.equal(ideas.length,100)
  assert.equal(new Set(ideas.map(i=>i.id)).size,100)
  assert.equal(new Set(ideas.map(i=>i.title)).size,100)
  for(const i of ideas){
   assert.ok(i.problem.length>30 && i.brief.length>25 && i.demo.length>30)
   assert.ok(!/Omni_|Problem Statement Book|Hackathon 2026 \|/i.test(JSON.stringify(i)))
  }
 })
})

import {challengeDays} from './minutes'
test('only challenge minutes within membership dates, recomputed on edits',()=>{
 const log=(minutes:number)=>({minutes,count:3,note:'private'})
 const day={Coding:log(30),Projects:log(40),Hackathons:log(15),Applications:log(5)}
 const logs={'2026-12-28':day,'2026-12-29':day,'2026-12-30':day}
 const read=(type:string)=>challengeDays(type,logs,'2026-12-29','2026-12-29')
 assert.deepEqual(read('Coding'),{'2026-12-29':30})
 assert.deepEqual(read('Projects'),{'2026-12-29':55})
 assert.deepEqual(read('Networking'),{'2026-12-29':90})
 day.Coding.minutes=0
 assert.deepEqual(read('Coding'),{})
})
