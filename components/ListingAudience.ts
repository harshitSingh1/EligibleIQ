'use client';
import {createContext,useContext,useMemo} from 'react';
import type {StudentProfile, OpportunityRecord} from '@/lib/opportunities-data';
import {fitsAudience} from '@/lib/passport/profile-preferences';

export const ListingAudience=createContext<StudentProfile['genderEligibility']>(undefined);

export function useAudienceListings(records:OpportunityRecord[]){
  const gender=useContext(ListingAudience);
  return useMemo(()=>records.filter(o=>fitsAudience(o,gender)),[records,gender]);
}
