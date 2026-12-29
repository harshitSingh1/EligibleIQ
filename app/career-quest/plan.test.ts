import {describe,test,expect} from 'bun:test'
import {goals,tracks,questions,period,plan,question,type State} from './plan'
import ideas from './ideas.json'
import {quotes} from './quotes'
describe('Career Quest',()=>{
 test('every goal and stage returns exactly five prompts, with feedback for either branch',()=>{
  for(const stage of tracks)for(const goal of goals)for(const tech of [false,true]){
   const s={stage,tech,activeDays:5,answers:[goal,'10','0','No','Yes']} as State
   expect(questions(s)).toHaveLength(3)
   for(let step=0;step<5;step++){
    expect(question({...s,step}).title).toBeTruthy()
    expect(question({...s,step}).feedback).toBeTruthy()
   }
   if(!tech)expect(plan(goal,false)).not.toContain('Coding')
  }
 })
 test('applications determine whether to ask about responses',()=>{
  const s={stage:'Fresher',answers:['First job','5','0']} as State
  expect(questions(s)[1]).toBe('project')
  s.answers[2]='3'
  expect(questions(s)[1]).toBe('replies')
 })
 test('calendar periods handle year boundaries and leap days',()=>{
  expect(period('Quarter',-1,new Date(2026,0,1))).toEqual(['2025-10-01','2026-01-01'])
  expect(period('Month',0,new Date(2024,1,29))).toEqual(['2024-02-01','2024-03-01'])
  expect(period('Year',0,new Date(2026,11,31))).toEqual(['2026-01-01','2027-01-01'])
  expect(period('Week',0,new Date(2027,0,1))).toEqual(['2026-12-28','2027-01-04'])
 })
 test('content pools are populated',()=>{
  expect(ideas).toHaveLength(200)
  expect(new Set(quotes).size).toBe(100)
 })
})
