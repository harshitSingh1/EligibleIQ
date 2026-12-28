import {expect,it} from 'bun:test';
import {INITIAL_OPPORTUNITIES,type OpportunityRecord} from '../../opportunities-data';
import {scoreOpportunitySearch,generateSearchSuggestions} from '../search';

const opening:OpportunityRecord={
 ...INITIAL_OPPORTUNITIES[0],id:'feed-test',title:'Frontend Developer Intern',
 organization:'Example',summary:'Web interfaces',category:'Internships',requiredSkills:['Python'],
 workMode:'Remote',location:'Bengaluru',status:'published',isDemoData:false,
};
const matches=(query:string,opp=opening)=>scoreOpportunitySearch({
 opp,query,personalizationEnabled:false,
 deadlineMetrics:{daysRemaining:null,isClosingSoon:false,isExpired:false},
}).matched;

it('uses the same intent on the homepage and in results',()=>{
 for(const query of ['software','sofware','show me remote software internships','Python internships in Bangalore','wfh frontend intern']){
  expect(matches(query)).toBe(true);
  expect(generateSearchSuggestions([opening],query).some(s=>s.opportunityId===opening.id)).toBe(true);
 }
 expect(matches('software jobs in Pune')).toBe(false);
 expect(matches('SDE',{...opening,title:'Software Engineer'})).toBe(true);
 expect(matches('software',{...opening,title:'Finance Intern',classification:undefined,summary:'Use office software'})).toBe(false);
});
it('keeps demo and draft roles out of search suggestions',()=>{
 expect(generateSearchSuggestions([{...opening,isDemoData:true},{...opening,status:'draft'}],'software')).toEqual([]);
});
