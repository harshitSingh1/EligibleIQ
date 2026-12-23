import React from 'react';
import { Rocket, BriefcaseBusiness, Landmark, ClipboardCheck, CodeXml, Trophy, GraduationCap,
  Award, GitFork, Users, Monitor, FlaskConical, Wrench, Compass, type LucideIcon } from 'lucide-react';

const symbols = new Map<string, LucideIcon>([
  ['Internships', Rocket], ['Jobs', BriefcaseBusiness], ['Government', Landmark],
  ['Exam-based recruitment', ClipboardCheck], ['Hackathons', CodeXml], ['Competitions', Trophy],
  ['Scholarships', GraduationCap], ['Fellowships', Award], ['Open source', GitFork],
  ['Student programs', Users], ['Virtual experiences', Monitor], ['Research', FlaskConical],
  ['Apprenticeships', Wrench],
]);

export default function OpportunityBadge({ category }: { category: string }) {
  const Icon = symbols.get(category) ?? Compass;
  return (
    <span className="iq-badge">
      <span className="iq-gem" aria-hidden="true"><Icon size={20} strokeWidth={2.1} /></span>
      {category}
    </span>
  );
}
