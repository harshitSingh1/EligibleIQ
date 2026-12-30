import {test} from 'node:test'
import assert from 'node:assert/strict'
import {excludedPosting,postingIdentity,closedNotice} from '../closed-postings'
import {isLivePublicRecord} from '../records'
import {currentFeedRows} from '../../ingestion/employer-cache'
import type {OpportunityRecord} from '../../opportunities-data'
test('closed Lever job stays blocked across IDs, aliases and cached pages',()=>{
 const url='https://jobs.lever.co/meesho/4699e2bb-8067-46dd-8be7-e8f94e5b476c'
 const o={id:'feed-copy',status:'published',officialUrl:url+'/apply?source=college'} as OpportunityRecord
 assert.equal(postingIdentity(url),postingIdentity(o.officialUrl))
 assert.ok(excludedPosting(o))
 assert.ok(!isLivePublicRecord(o))
 assert.deepEqual(currentFeedRows({foo:{checked:10,rows:[o]}},11),[])
 assert.ok(!excludedPosting({officialUrl:url+'1'}))
 assert.ok(!excludedPosting({officialUrl:'https://jobs.lever.co/meesho'}))
})
test('explicit closure signals',()=>{
 for(const s of ['This job has expired','This role is no longer available','Applications have now closed','This position has been filled'])assert.ok(closedNotice(s))
 assert.ok(!closedNotice('Apply until the position is filled.'))
})
