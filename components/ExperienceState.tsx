import Link from 'next/link';
import styles from './ExperienceState.module.css';
type StateKind = 'loading' | 'empty' | 'error' | 'not-found' | 'restricted' | 'unavailable';
export default function ExperienceState({kind,title,description,actionHref,actionLabel,children}:{kind:StateKind;title:string;description:string;actionHref?:string;actionLabel?:string;children?:React.ReactNode}) {
  return <section className={styles.state} aria-busy={kind === 'loading' ? true : undefined}>
    <svg viewBox="0 0 180 126" className={styles.art} aria-hidden="true" focusable="false">
      <ellipse cx="90" cy="112" rx="62" ry="8" fill="#643CFF" opacity=".13"/><path d="M30 42L89 14 149 42 90 71Z" fill="#E8DFFF"/><path d="M30 42V88L90 116V71Z" fill="#9D85FF"/><path d="M90 71L149 42V88L90 116Z" fill="#643CFF"/>
      {kind === 'loading' ? <g className={styles.signal}><circle cx="90" cy="48" r="13" fill="none" stroke="#643CFF" strokeWidth="4" strokeDasharray="55 28"/></g> : kind === 'error' || kind === 'unavailable' || kind === 'restricted' ? <g stroke="#FFC857" strokeWidth="5" strokeLinecap="round"><path d="M90 32V48"/><path d="M90 57V58"/></g> : <g fill="none" stroke="#643CFF" strokeWidth="4" strokeLinecap="round"><circle cx="85" cy="43" r="12"/><path d="M94 52L106 64"/></g>}
    </svg>
    <div role={kind === 'loading' ? 'status' : undefined}><h1 className={styles.title}>{title}</h1><p className={styles.description}>{description}</p></div>
    {(actionHref && actionLabel || children) ? <div className={styles.actions}>{children}{actionHref && actionLabel ? <Link className={styles.link} href={actionHref}>{actionLabel}</Link> : null}</div> : null}
  </section>;
}
