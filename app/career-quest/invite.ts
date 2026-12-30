export const shortCode=(token:string)=>token.slice(0,12).toUpperCase()
export function normalizeInvite(input:string){
 const raw=(input.split('#').pop()||'').trim().replace(/^join\./i,'').replace(/[\s-]/g,'')
 if(/^[a-f0-9]{12}$/i.test(raw))return raw.toUpperCase()
 if(/^[a-f0-9]{32}\.[a-f0-9]{32}$/i.test(raw))return raw.toLowerCase()
 return ''
}
export const joinErrors:Record<string,string>={
 invalid:'Enter a 12-character code or paste the complete invite link.',
 unknown:'This code doesn’t match an active invite. Ask the host to copy the current code.',
 ambiguous:'This code matches multiple challenges. Ask the host to reset it.',
 ended:'This challenge has ended.',
 removed:'You were removed from this challenge. Contact the host before rejoining.',
 full:'This challenge already has 20 members.',
 limit:'You’re already in 12 challenges. Leave one before joining another.',
 name:'A display name is required. Update your name in Settings.',
 '401':'Sign in with a verified account to join.',
 '503':'The challenge service is temporarily unavailable. Try again shortly.'
}
