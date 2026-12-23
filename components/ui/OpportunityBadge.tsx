import React from 'react';
import { Rocket, BriefcaseBusiness, Landmark, ClipboardCheck, CodeXml, Trophy, GraduationCap,
  Award, GitFork, Users, Monitor, FlaskConical, Wrench, Compass, type LucideIcon } from 'lucide-react';

const icon = (Icon: LucideIcon) => <Icon size={20} strokeWidth={2.1} />;
const fallback = icon(Compass);
const symbols = new Map<string, React.ReactElement>([
  ['Internships', icon(Rocket)], ['Jobs', icon(BriefcaseBusiness)], ['Government', icon(Landmark)],
  ['Exam-based recruitment', icon(ClipboardCheck)], ['Hackathons', icon(CodeXml)], ['Competitions', icon(Trophy)],
  ['Scholarships', icon(GraduationCap)], ['Fellowships', icon(Award)], ['Open source', icon(GitFork)],
  ['Student programs', icon(Users)], ['Virtual experiences', icon(Monitor)], ['Research', icon(FlaskConical)],
  ['Apprenticeships', icon(Wrench)],
]);

export default function OpportunityBadge({ category }: { category: string }) {
  return (
    <span className="iq-badge">
      <span className="iq-gem" aria-hidden="true">{symbols.get(category) ?? fallback}</span>
      {category}
    </span>
  );
}
