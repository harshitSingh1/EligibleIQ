'use client'
import {useEffect,useState} from 'react'
import {X} from 'lucide-react'
import {useFirebase} from './FirebaseProvider'
import styles from './GoogleGuestPrompt.module.css'

const key='eligibleiq.googlePrompt.until'
let hiddenUntil=0
export function dismissGooglePrompt(){
 hiddenUntil=Date.now()+7*86400000
 try{localStorage.setItem(key,String(hiddenUntil))}catch{}
}

export default function GoogleGuestPrompt(){
 const {signInWithGoogle,authError}=useFirebase()
 const [visible,show]=useState(false)
 const [busy,wait]=useState(false)
 const [attempted,attempt]=useState(false)
 const [failed,fail]=useState(false)
 useEffect(()=>{
  if(hiddenUntil>Date.now())return
  try{if(Number(localStorage.getItem(key))>Date.now()||sessionStorage.getItem(key))return}catch{}
  const timer=setTimeout(()=>{
   if(document.hidden||document.querySelector('dialog[open], [aria-modal="true"], input:focus, textarea:focus'))return
   try{sessionStorage.setItem(key,'seen')}catch{}
   show(true)
  },2500)
  return ()=>clearTimeout(timer)
 },[])
 useEffect(()=>{
  if(!visible)return
  function close(e:KeyboardEvent){
   if(e.key==='Escape'){dismissGooglePrompt();show(false)}
  }
  window.addEventListener('keydown',close)
  return ()=>window.removeEventListener('keydown',close)
 },[visible])
 if(!visible)return null
 async function connect(){
  if(busy)return
  wait(true);attempt(true);fail(false)
  try{await signInWithGoogle()}catch{fail(true)}finally{wait(false)}
 }
 return <aside className={styles.prompt} aria-label="Sign in to EligibleIQ">
  <button type="button" className={styles.close} aria-label="Dismiss Google sign-in" onClick={()=>{dismissGooglePrompt();show(false)}}><X size={18}/></button>
  <strong>Keep your shortlist handy</strong>
  <p>Sign in to save opportunities and track applications across devices.</p>
  <button type="button" className={styles.google} disabled={busy} onClick={connect}>
   <svg width="19" height="19" viewBox="0 0 24 24" aria-hidden="true">
    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.76h3.57c2.09-1.92 3.27-4.75 3.27-8.09Z"/>
    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.76c-.99.66-2.25 1.05-3.71 1.05-2.86 0-5.29-1.93-6.16-4.53H2.15v2.84A11 11 0 0 0 12 23Z"/>
    <path fill="#FBBC05" d="M5.84 14.1a6.64 6.64 0 0 1 0-4.2V7.06H2.15a11 11 0 0 0 0 9.88Z"/>
    <path fill="#EA4335" d="M12 5.37c1.62 0 3.07.56 4.21 1.65l3.15-3.15A10.56 10.56 0 0 0 12 1a11 11 0 0 0-9.85 6.06L5.84 9.9C6.71 7.3 9.14 5.37 12 5.37Z"/>
   </svg>{busy?'Signing in…':'Continue with Google'}
  </button>
  {attempted&&!busy&&(failed||authError)&&<p role="status">Sign-in didn’t finish. Try again or <a href="/sign-in">use email</a>.</p>}
 </aside>
}
