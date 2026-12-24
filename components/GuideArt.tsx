import s from './Guide.module.css';

export default function GuideArt({index}:{index:number}){
  const art=[
    <g key="project">
      <rect width="222" height="155" rx="14" fill="white"/>
      <path d="M0 29H222"/><circle cx="16" cy="15" r="4" fill="#ff7369"/><circle cx="32" cy="15" r="4" fill="#ffdb56"/>
      <rect x="14" y="44" width="97" height="95" rx="7" fill="#99e3ff"/>
      <circle cx="82" cy="67" r="13" fill="#ffda45"/>
      <path d="M15 112L46 78L73 109L91 92L110 119V138H15Z" fill="#4dcc94"/>
      <path d="M133 58h68m-68 19h44m-44 19h55"/>
      <rect x="133" y="114" width="45" height="14" rx="7" fill="#fb869e"/>
    </g>,
    <g key="resume">
      <rect x="36" y="-15" width="155" height="195" rx="12" fill="white"/>
      <circle cx="77" cy="27" r="20" fill="#ffc654"/><path d="M112 18h55m-55 16h32M58 68h110M58 86h91M58 104h108M58 122h67"/>
      <circle cx="150" cy="111" r="42" fill="#b4f9ed" fillOpacity=".9"/><path d="M133 112l11 11 22-26M180 142l32 34" strokeWidth="10"/>
    </g>,
    <g key="mail">
      <path d="M5 52L110 -9L215 52V161H5Z" fill="#ffd756"/>
      <rect x="31" y="0" width="158" height="124" rx="10" fill="white"/>
      <path d="M57 27h59M57 47h101M57 67h88"/>
      <path d="M5 52L110 121L215 52V161H5Z" fill="#ffac5c"/><path d="M5 161L110 95L215 161Z" fill="#ffe274"/>
    </g>,
    <g key="demo">
      <rect x="12" width="195" height="137" rx="13" fill="#26234b"/>
      <rect x="26" y="14" width="167" height="103" rx="5" fill="#dcf8ff"/>
      <path d="M0 137H222Q222 158 203 158H18Q0 158 0 137Z" fill="white"/>
      <path d="M75 44L51 65L75 86M144 44L168 65L144 86M119 35L102 96" strokeWidth="9"/>
    </g>,
    <g key="cash">
      <rect x="10" y="31" width="190" height="126" rx="16" fill="#c9baff"/>
      <path d="M28 65L78 -13L172 65Z" fill="#89efd1"/><rect x="10" y="61" width="190" height="106" rx="13" fill="#b4fff0"/>
      <rect x="137" y="89" width="79" height="47" rx="16" fill="white"/><circle cx="159" cy="112" r="6" fill="#29274e"/>
      <circle cx="76" cy="46" r="43" fill="#ffdc55"/><path d="M61 27h31M61 39h31M61 27q35 17 0 24l22 17" strokeWidth="5"/>
    </g>,
    <g key="rocket" transform="rotate(34 110 80)">
      <path d="M80 90Q38 95 43 151L86 128M137 90Q181 95 176 151L132 128" fill="#f97877"/>
      <path d="M93 132Q73 160 110 190Q148 154 126 132" fill="#ffda51"/>
      <path d="M81 132Q60 33 110 -24Q160 33 139 132Z" fill="white"/>
      <path d="M84 20Q92 -5 110 -24Q128 -5 136 20Z" fill="#ff7878"/>
      <circle cx="110" cy="67" r="21" fill="#81eaff"/><path d="M83 115h54"/>
    </g>
  ];
  return <svg viewBox="0 0 400 285" aria-hidden="true" className={s.art}>
    <circle cx="194" cy="137" r="129" fill="#fff" opacity=".12"/>
    <ellipse cx="212" cy="248" rx="151" ry="14" fill="#1d1642" opacity=".22"/>
    <g stroke="#221d45" strokeWidth="3.5" strokeLinejoin="round" strokeLinecap="round">
      <g transform="translate(59 51) rotate(-8 110 80)">{art[index]}</g>
      <g className={s.float}>
        <path d="M290 225l-13 25h-19M320 223l12 26h16M254 183Q221 196 211 160M354 177q30 1 26-26" fill="none" strokeWidth="9"/>
        <circle cx="210" cy="155" r="11" fill="white"/><circle cx="380" cy="147" r="10" fill="white"/>
        <path d="M298 133V109"/><circle cx="298" cy="104" r="9" fill="#ff8bad"/>
        <rect x="247" y="127" width="109" height="101" rx="34" fill="#ffdf56"/>
        <rect x="259" y="145" width="85" height="48" rx="22" fill="#221d45"/>
        <path d="M279 164v8M324 164v8M296 173q6 8 12 0" stroke="white" fill="none" strokeWidth="6"/>
        <path d="M288 209h25" strokeWidth="7"/>
      </g>
      <path d="M327 23l6 18 17 7-17 6-6 18-6-18-18-6 18-7Z M35 164l5 13 14 5-14 5-5 13-5-13-14-5 14-5Z" fill="#ffe655"/>
    </g>
  </svg>;
}
