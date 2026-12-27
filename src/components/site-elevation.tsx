const series = (count: number) => Array.from({ length: count }, (_, i) => i);

// Decorative elevations only. Never infer dimensions or project data from the artwork.
export function Elevation({ name, icon = false }: { name: string; icon?: boolean }) {
  const bridge = /bridge|كوبري|كوبرى|جسر|المرازيق/i.test(name);
  const station = /\bbrt\b|station|محطة/i.test(name);
  const tower = /tower|برج/i.test(name);
  if (icon) return (
    <svg aria-hidden="true" viewBox="0 0 36 30" fill="none" stroke="currentColor" strokeWidth="1.35">
      <path d="M1 25H35"/>
      {bridge ? <path d="M17 29V4H19V29M1 22H35L19 5M1 22L17 5M8 22L17 7M28 22L19 7M13 22L17 8M23 22L19 8"/> :
       station ? <path d="M2 13L34 3V6L2 16ZM6 15V25H9V14M27 8V25H30V7M13 13V22H24V9"/> :
       tower ? <path d="M11 25V7H14V4H17V1H19V4H22V7H25V25M15 10V24M18 8V24M21 10V24"/> :
       <path d="M3 25V13H13V25M10 13V6L20 3V25M20 6L27 8V13M24 25V13H33V25M6 17H10M6 21H10M14 9H17M14 13H17M27 17H30M27 21H30"/>}
    </svg>
  );

  return (
    <svg aria-hidden="true" className="fo-scene" viewBox="0 0 600 250" fill="none" stroke="currentColor">
      <g opacity=".18" strokeWidth=".6">
        {series(61).map(i => <path key={i} d={`M${i*10} 0v250`} />)}
        {series(26).map(i => <path key={i} d={`M0 ${i*10}h600`} />)}
      </g>
      <path opacity=".7" d="M20 48V16m-5 12 10-10M20 23H580M580 48V16m-5 12 10-10M160 55V19M440 55V19M160 41H440m-285 5 10-10m270 10 10-10"/>
      <g opacity=".26">
        {series(30).map(i => <rect key={i} x={20*i} y={141+i*13%32} width={16} height={46-i*13%32} />)}
      </g>
      {bridge ? <>
        {[160,440].map(x => <g key={x} transform={`translate(${x} 0)`}>
          {[-1,1].map(side => <g key={side} transform={`scale(${side} 1)`} strokeWidth=".95">
            {series(17).map(i => <path key={i} d={`M5 ${62+i*2}L${139-i*8} 177`}/>)}
          </g>)}
          <path fill="var(--field-paper)" strokeWidth="2" d="M-6 177V58H6V177M-10 184V218H10V184M-17 218H17V224H-17Z"/>
          <path d="M0 61V177M-5 185V217M0 185V217M5 185V217"/>
        </g>)}
        <path strokeWidth="2" d="M0 178H600M0 184H600M0 190H55L93 219H0M600 190H545L507 219H600"/>
        <path d="M0 173H600M0 181H600" />
        <path strokeDasharray="1 6" strokeWidth="5" d="M0 175H600"/>
        <g className="fo-water" opacity=".55">
          {series(95).map(i => <path key={i} d={`M${i*83%620-12} ${226+i*17%25}h${8+i%21}`}/>)}
        </g>
      </> : station ? <>
        <path strokeWidth="3" d="M36 127L565 62V70L36 135ZM0 202H600M0 209H600"/>
        {series(8).map(i => <path key={i} d={`M${62+i*67} ${132-i*8.25}V202h9V${131-i*8.25}`}/>)}
        <path d="M30 157H570M30 163H570M0 218H600M0 224H600"/>
        <path strokeDasharray="4 4" strokeWidth="26" d="M30 183H570"/>
      </> : <>
        {(tower ? [[104,133,110],[217,46,167],[388,112,108]] : [[50,116,127],[181,72,158],[343,95,95],[442,127,112]]).map(([x,y,w]) =>
          <g key={x} transform={`translate(${x} ${y})`}>
            <rect width={w} height={210-y} strokeWidth="2" fill="var(--field-paper)"/>
            <path d={`M6 0v-6h${w-12}v6M13 -6v-12h23v12M5 0V${210-y}`}/>
            {series(Math.floor((210-y)/15)).map(i =>
              <path key={i} d={`M10 ${i*15+9}H${w-5}`} strokeDasharray="7 4" strokeWidth="8" opacity=".6"/>)}
          </g>)}
        <path d="M0 210H600M0 214H600M0 229H600"/>
        <path strokeDasharray="22 16" d="M0 238H600"/>
      </>}
    </svg>
  );
}
