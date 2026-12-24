type Lab = {
  heading:string;
  lead:string;
  notes:[string,string][];
  gallery:string;
  cue:string;
  samples:[string,string,string][];
  links:[string,string][];
};
export const labs:Record<string,Lab>={
 portfolio:{
  heading:'Design for the first 30 seconds',
  lead:'A reviewer should be able to name your target role, find evidence and reach you without hunting through menus.',
  notes:[
    ['0–5 seconds · Make your role obvious','Put your name, target role and one sentence about the problems you solve above the fold. Try “Student data analyst exploring how people travel around campus.” Add a visible contact link.'],
    ['5–20 seconds · Curate two strong projects','Lead with the one closest to the role. Pair a screenshot with a specific design decision. Explain one trade-off, like choosing a smaller dataset so the demo runs on a phone. Credit teammates.'],
    ['20–30 seconds · Make proof easy to inspect','Link to the live result and a short walkthrough. For code, include setup instructions and a sample input. For design, label the screens. Ask a friend to find your best work on their phone without hints.']
  ],
  gallery:'Pick a project worth showing',
  cue:'Start small. Each idea produces something a reviewer can inspect.',
  samples:[
    ['Development','Build a study-room finder\n\nCreate a timetable for five fictional rooms. Let a student choose a time and find a free seat. Add a helpful state for fully booked hours.','Show a test that prevents two people booking the same room.'],
    ['Data','Investigate canteen queues\n\nRecord anonymous wait times by hour for a week. Clean the sheet, chart median waits and recommend one quieter lunch slot.','Show the source sheet and say why one week may be unrepresentative.'],
    ['Design','Redesign a confusing application\n\nSketch a scholarship form with a document checklist. Give three volunteers the same task using fictional data. Watch where they hesitate.','Pair the original sketch with one change prompted by a volunteer.']
  ],
  links:[['Student developer tools','https://education.github.com/pack']]
 },
 resume:{
  heading:'Help an ATS read your résumé',
  lead:'An applicant tracking system may extract text into fields. There’s no universal passing score. Aim for accurate parsing and a clear case for the role.',
  notes:[
    ['Use a predictable reading order','Choose one column with familiar headings like Education, Experience, Projects and Skills. Keep your name, email and phone in the main document. Avoid tables, icons in place of words, text boxes, skill bars and scanned pages.'],
    ['Match the role honestly','Underline three requirements in the listing. If it asks for SQL joins, show where you joined two datasets and why. Spell out an unfamiliar acronym once. Leave out skills you cannot explain and never hide keywords.'],
    ['Check the actual upload','Follow the requested file type. If PDF is accepted, export selectable text. Paste everything into a plain-text editor and check dates, links and section order. Correct any misread fields in the application preview. This test cannot predict ranking.']
  ],
  gallery:'Choose a one-page structure',
  cue:'Copy a starter outline and replace every bracket. Omit empty sections.',
  samples:[
    ['First internship','[Name] | [Email] | [Phone] | [Portfolio URL]\n\nEDUCATION\n[Degree], [College] | Expected [Month Year]\n\nPROJECTS\n[Project] | [Link]\n• [What you built and who used it]\n• [Method and result]\n\nSKILLS\n[Relevant tools and languages]\n\nLEADERSHIP\n[Club role] | [Contribution]','Use coursework as evidence when you have no formal experience.'],
    ['Prior experience','[Name] | [Email] | [Phone] | [Profile URL]\n\nEXPERIENCE\n[Role], [Organisation] | [Start – End]\n• [Action, scope and outcome]\n• [Collaboration or process improvement]\n\nPROJECTS\n[Relevant project and evidence]\n\nEDUCATION\n[Degree and graduation date]\n\nSKILLS\n[Tools used in the work above]','Lead with your most recent relevant role.'],
    ['Research','[Name] | [Email] | [Phone] | [Work URL]\n\nEDUCATION\n[Degree, institution and date]\n\nRESEARCH EXPERIENCE\n[Question] | [Lab or course] | [Dates]\n• [Dataset, method and your contribution]\n• [Finding and limitation]\n\nTECHNICAL SKILLS\n[Methods and software]\n\nPRESENTATIONS\n[Poster, venue and date]','For academic applications, follow the lab’s CV instructions if they differ.']
  ],
  links:[['Greenhouse parsing guidance','https://support.greenhouse.io/hc/en-us/articles/200989175-Unsuccessful-resume-parse']]
 },
 'cold-email':{
  heading:'Find the right person first',
  lead:'A targeted note can clarify a role, uncover a research project or get useful feedback. Submit the official application whenever one is required.',
  notes:[
    ['Choose by the question','Ask an alumnus about team culture, a recruiter about an advertised role, or a lab lead about a specific paper. For product feedback, find the person who wrote the release notes.'],
    ['Search from a reliable starting point','Search “[company] [team] engineering blog” or “site:ac.in [topic] lab faculty”. On LinkedIn, try your college plus a role and company, then filter for people. Verify their current role on the organisation’s site.'],
    ['Use a professional channel','Use an address explicitly listed for enquiries, an alumni introduction or a professional message. Respect contact preferences. Avoid scraped lists, guessed private emails and sending the same pitch to an entire team.']
  ],
  gallery:'Choose the conversation',
  cue:'Replace the brackets with true details. Keep one request per message.',
  samples:[
    ['Alumni','Subject — A question about [team] at [company]\n\nHi [Name],\nI’m studying [subject] at [shared college]. I saw your move from [course] to [role]. I’m choosing between [project A] and [project B]. Which would better reflect your team’s day-to-day work?\n\nThanks,\n[Name]','Use this when deciding what to build before applying.'],
    ['Recruiter','Subject — [Role ID] · Question about [requirement]\n\nHi [Name],\nI’m a [graduation year] student interested in [role]. The listing asks for [skill]. I used it in [short project description]. Does a course project count toward that requirement?\n\nThank you,\n[Name]','Ask about a genuine gap in the posting.'],
    ['Research lab','Subject — [Paper topic] · Student project enquiry\n\nHello [Name],\nYour paper on [topic] made me curious about [specific finding]. I tried [small replication] and saw [observation]. Would your group be open to a short project on [question] this term?\n\nBest,\n[Name and programme]','Check whether the lab already has an application procedure.']
  ],
  links:[['Search LinkedIn','https://www.linkedin.com/search/results/people/'],['Find papers on Google Scholar','https://scholar.google.com/']]
 },
 hackathons:{
  heading:'Run a 24-hour build',
  lead:'Use this as a sample clock. The event’s own eligibility, judging criteria and submission deadline take priority.',
  notes:[
    ['Hours 0–2 · Set the finish line','Read the rules for prior work, AI and sponsor tools. Translate the highest-weight criterion into a visible demo moment. Agree on a single input, action and result. Assign an owner to each part.'],
    ['Hours 2–12 · Connect the pieces','Start with a tiny sample dataset. By hour six, connect one screen to a working function. Commit a stable version before adding extras. Rotate breaks and give each teammate a chance to run it.'],
    ['Hours 12–20 · Test the weak spots','Try an empty input and a failing connection. Ask someone outside the team to use the product. Freeze features, fix blockers and record a backup run where permitted.'],
    ['Hours 20–24 · Submit with a buffer','Upload the repository, demo and credits early. Check permissions from a signed-out browser. Save the submission receipt. Use remaining time to practise answers about cost, limitations and what you built during the event.'],
    ['Judge’s lens · What earns confidence?','Impact — show the user’s old pain point. Originality — compare one choice with an existing alternative. Execution — run the hard part live and label any simulation. Feasibility — name the biggest constraint. Clarity — finish with one measurable outcome.']
  ],
  gallery:'Three Omnikon build ideas',
  cue:'Original demo concepts based on Omnikon’s 2026 Software Edition. Use the IDs to find the full statements in the problem book.',
  samples:[
    ['Accessible lessons','Omni_EdTech_6 · Lesson switcher\n\nPair a short lesson with a synchronised transcript, keyboard navigation and text descriptions of diagrams. Let the learner jump from a sentence to the relevant moment.','Demo with sound muted, then use only the keyboard. Can someone reach the same answer?'],
    ['Streetlights','Omni_SmartCity_8 · Night walk simulator\n\nReplay fictional pedestrian counts along one street. Compare fixed brightness with a simulated schedule that varies within a stated minimum.','Show estimated energy use and what happens if a sensor fails. Keep it a simulation.'],
    ['E-waste','Omni_CleanTech_8 · Repair relay\n\nA student lists a broken headset. Match it to a fictional repair club by fault and location, then track the handoff through to repair or reuse.','Show a failed match too. Count confirmed repairs separately from listings.']
  ],
  links:[['Example event judging rules','https://mlh-signodes.devpost.com/rules']]
 },
 'student-income':{
  heading:'Should you take the gig?',
  lead:'A good first gig fits around your degree, builds a useful skill and has a clear stopping point.',
  notes:[
    ['Green light · You have a repeatable skill','Block classes, study, sleep and exam preparation first. If two spare hours remain this week, try one small assignment with a known client. Agree on when you’ll be offline.'],
    ['Yellow light · Count the hidden hours','Include outreach, calls, preparation, delivery and edits. A ₹900 task with ₹100 in expenses and four hours of total effort leaves ₹200 per hour before taxes. Compare that with tutoring nearby or using the time for placement prep.'],
    ['Red light · Decline or pause','Pause if grades or sleep slip, deadlines overlap exams or the client wants unlimited edits. Decline graded work for another student, requests to move money and offers requiring a deposit to unlock earnings.'],
    ['After two weeks · Keep or quit','Log hours, money received and one new skill. If you spent most of the time bidding, try a direct campus referral. If you still have no useful return, stop the experiment and protect study time.']
  ],
  gallery:'Pick a route to your first client',
  cue:'Start with one channel. Check age, eligibility, fees and payment rules before creating an account.',
  samples:[
    ['Tutoring','Campus groups · 30-minute revision session\n\nAsk your department society for permission to offer a small group lesson. Prepare one practice problem in Google Docs and a short self-check.','Offer a single session first. Never promise a grade.'],
    ['Freelancing','Upwork · Fixed-scope spreadsheet cleanup\n\nCreate a before-and-after sample using fictional rows. Look for a job with a clear file size and deadline. Explain how you’ll identify duplicates.','Proposals can consume Connects. Check the cost and service fee before bidding. Skip paid boosts during your trial.'],
    ['Creative work','Fiverr or student clubs · Event graphics\n\nMake a sample poster and matching story in Canva using assets you can use commercially. Describe the file formats, turnaround and number of revisions.','Check your net earnings after fees. Get permission before displaying client work publicly.']
  ],
  links:[['Upwork costs','https://www.upwork.com/pricing/freelancer'],['Fiverr earnings','https://help.fiverr.com/hc/en-us/articles/9234443621137-Your-earnings-page'],['Canva','https://www.canva.com/'],['Scam warning signs','https://consumer.ftc.gov/consumer-alerts/2026/02/how-avoid-side-hustle-scam']]
 },
 'project-to-startup':{
  heading:'Set a ₹0 experiment budget',
  lead:'Test demand with tools you already have. This limits extra cash spending during validation. Time still has a cost, and a later launch may require money.',
  notes:[
    ['Set hard limits before building','Try four hours across seven days. Skip domains, paid ads, inventory, loans and services that require a card. If a free tier has automatic overages or unclear terms, use a local file instead.'],
    ['Run the service by hand','Describe one outcome in a shared document. Invite a few volunteers through a college society. Collect only the minimum details with permission, track requests in a sheet and deliver manually. Avoid promising a paid launch.'],
    ['Decide what counts as traction','Track invitations, actual uses and repeat requests. If nobody comes back, ask what they used instead. If users return, identify the step that costs you the most time before automating anything.'],
    ['Close the experiment cleanly','Tell testers when it ends. Return any work you promised, remove access to shared files, delete unneeded personal data and check for active subscriptions. Keep an anonymised summary for your portfolio.']
  ],
  gallery:'Find support at the right stage',
  cue:'Funding is competitive. Start with a one-page brief covering the problem, evidence, next milestone and exactly what you need.',
  samples:[
    ['Campus','College incubator or entrepreneurship cell\n\nAsk the faculty coordinator about student prototype calls, demo days and access to labs. Bring your test results and request one concrete resource, such as two hours of lab time.','Ask about fees, ownership and whether awards are reimbursed only after spending. Skip upfront costs if your budget is zero.'],
    ['Prototype grant','DST NIDHI–PRAYAS · India\n\nIf your project involves a physical prototype, look for participating centres and check the current call. Prepare a parts list, test plan and milestone budget.','A software-only project should look for a software-friendly call. Verify eligibility and permitted expenses before making purchases.'],
    ['Pilot partner','A local organisation with the same problem\n\nShow a working pilot to a club, school or small business. Ask whether they would sponsor a defined second test or provide tools directly.','Agree on scope, payment and data responsibilities before committing. For mentoring, explore Startup India MAARG separately from funding.']
  ],
  links:[['DST prototype support','https://nidhi.dst.gov.in/schemes-programmes/nidhiprayas/'],['Startup India mentorship','https://maarg.startupindia.gov.in/']]
 }
};
