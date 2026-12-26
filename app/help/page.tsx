import PublicSiteFooter from '@/components/PublicSiteFooter';
import HelpCenterExperience from '@/components/HelpCenterExperience';

export const metadata = {
  title: 'Help & contact | EligibleIQ',
  description: 'Find answers about your Passport, applications and account, contact support or check replies.',
};

export default function HelpPage() {
  return <><HelpCenterExperience /><PublicSiteFooter /></>;
}
