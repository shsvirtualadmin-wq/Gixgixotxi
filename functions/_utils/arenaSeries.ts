// Kept outside the browser bundle. Only the gated admin route returns answer keys.
const day = 86400000;
const subjects = ['Mathematics','Biology','Mathematics','Mathematics','Physics','Mathematics','General'];
const names = ['NUST NET Mathematics','MDCAT Biology','FAST Mathematics','IBA Quantitative','ECAT Physics','FBISE Mathematics','National Grand Mock'];
const bio = [
'Which organelle modifies and sorts secretory proteins?|Golgi apparatus|Nucleolus|Centriole|Peroxisome',
'Which enzyme joins Okazaki fragments?|DNA ligase|Helicase|Primase|RNA polymerase',
'Where does glycolysis occur?|Cytosol|Mitochondrial matrix|Nucleus|Golgi apparatus',
'Which cells secrete insulin?|Pancreatic beta cells|Alpha cells|Hepatocytes|Platelets',
'Which bond links adjacent nucleotides along one DNA strand?|Phosphodiester|Hydrogen|Peptide|Glycosidic',
'Which vessel carries oxygenated blood to the left atrium?|Pulmonary vein|Pulmonary artery|Aorta|Vena cava',
'Which process separates homologous chromosomes?|Anaphase I|Anaphase II|Mitotic anaphase|Prophase I',
'Which structure increases absorption in the small intestine?|Villi|Alveoli|Nephrons|Tracheids',
'Which pigment forms the reaction centre of both plant photosystems?|Chlorophyll a|Chlorophyll b|Xanthophyll|Carotene',
'Which molecule delivers amino acids to a ribosome?|tRNA|mRNA|DNA|ATP',
'Which enzyme unwinds DNA during replication?|Helicase|Ligase|Catalase|Lipase',
'Which structure controls gas exchange in a leaf by changing its shape?|Guard cell|Root hair|Sieve tube|Vessel element',
'Where does the Calvin cycle occur?|Chloroplast stroma|Thylakoid lumen|Cytosol|Cristae',
'Which type of immunity follows vaccination?|Artificial active|Artificial passive|Natural passive|Innate',
'Which nephron region normally reabsorbs most filtered glucose?|Proximal convoluted tubule|Collecting duct|Loop of Henle|Distal convoluted tubule',
'What forms the spindle fibres of a dividing cell?|Microtubules|Cellulose|Collagen|Phospholipids',
'Which enzyme converts hydrogen peroxide to water and oxygen?|Catalase|Amylase|Pepsin|Trypsin',
'Which part of the brain coordinates balance and movement?|Cerebellum|Hypothalamus|Medulla|Thalamus',
'Which plant tissue carries sucrose from source to sink?|Phloem|Xylem|Cork|Epidermis',
'Which white blood cell differentiates into antibody-secreting plasma cells?|B lymphocyte|Neutrophil|Monocyte|Eosinophil'
];
export function series(now: number) {
  // First future Monday at 20:00 in Pakistan (UTC+5).
  const local = new Date(now + 5*3600000);
  const first = Date.UTC(local.getUTCFullYear(),local.getUTCMonth(),local.getUTCDate(),15);
  const monday = first + ((8-local.getUTCDay())%7)*day + (local.getUTCDay()===1 && first<=now ? 7*day : 0);
  return Array.from({length:14},(_,i)=>{
    const d=i%7, startAt=monday+i*day;
    const questions=Array.from({length:d===6?20:10},(_,j)=>{
      const n=3+j+10*Math.floor(i/7)+(d===1?0:21*d), k=j%5+2;
      const physics: [string,number][]=[
        ['A '+n+' kg body accelerates at '+k+' m/s². Net force in N?',n*k],
        ['A '+n+' Ω resistor carries '+k+' A. Power in watts?',n*k*k],
        ['A wave has frequency '+n+' Hz and wavelength '+k+' m. Speed in m/s?',n*k],
        ['A '+n+' N force moves a body '+k+' m along the force. Work in J?',n*k],
        ['An object starts from rest with acceleration '+n+' m/s². Speed after '+k+' s in m/s?',n*k],
        ['A '+n+' kg mass moves at '+k+' m/s. Momentum in kg m/s?',n*k],
        ['A '+n+' V source transfers '+k+' C. Energy in joules?',n*k],
        ['A '+n+' N force acts normally over 2 m². Pressure in Pa?',n/2],
        ['A '+n+' kg mass rises '+k+' m. Gain in potential energy in J for g = 10 m/s²?',10*n*k],
        ['A '+n+' A current flows for '+k+' s. Charge in coulombs?',n*k]
      ];
      const math: [string,number][]=[
        ['If '+k+'x + 7 = '+(k*n+7)+', find x.',n],
        ['Find the sum of the first '+n+' positive integers.',n*(n+1)/2],
        ['Find the determinant of the matrix [ '+n+', 2 ; 1, '+k+' ].',n*k-2],
        ['For f(x) = x² + '+k+'x, evaluate f('+n+').',n*n+k*n],
        ['How many unordered pairs can be chosen from '+n+' distinct objects?',n*(n-1)/2],
        ['Find the larger root of x² − '+(n+k)+'x + '+n*k+' = 0.',Math.max(n,k)],
        ['Find term '+n+' of the arithmetic sequence starting at 3 with common difference '+k+'.',3+(n-1)*k],
        ['If log₂(x) + '+n+' = '+(n+k+2)+', find x.',2**(k+2)],
        ['A right triangle has legs '+n+' and '+(2*k)+'. Find its area.',n*k],
        ['Find the remainder when '+(n*n+7)+' is divided by 11.',(n*n+7)%11]
      ];
      const quantitative: [string,number][]=[
        ['Find 15% of '+(20*n)+'.',3*n],
        ['The ratio of boys to girls is 3:5. There are '+(8*n)+' students. How many girls?',5*n],
        ['An item costs Rs '+(10*n)+' after a 20% discount. Original price in rupees?',12.5*n],
        ['Average of '+(n-2)+', '+n+' and '+(n+5)+'?',n+1],
        ['A cyclist covers '+(n*k)+' km in '+k+' hours. Average speed in km/h?',n],
        ['A price rises from 200 to '+(200+2*n)+'. Percentage increase?',n],
        ['If '+k+' pens cost Rs '+n*k+', what do 7 pens cost in rupees?',7*n],
        ['A tank holds '+(8*n)+' L. How many litres are needed to fill it from 3/8 full?',5*n],
        ['Profit on Rs '+(100*n)+' at 12% in rupees?',12*n],
        ['A worker makes '+n+' units per hour. Output in 90 minutes?',1.5*n]
      ];
      const index=(j+3*d)%10;
      const [prompt,v]=d===4||d===6&&j>=10?physics[index]:d===3?quantitative[index]:math[index];
      const [question,...options]=d===1?bio[n-3].split('|'):[prompt,...[v,v+k,v===0?1:v-1,v+2*k].map(String)];
      const answer=options[0];
      for(let z=3;z>0;z--){ const pick=Math.floor(Math.random()*(z+1)); [options[z],options[pick]]=[options[pick],options[z]]; }
      const correctIndex=options.indexOf(answer);
      return {id:'series-'+startAt+'-'+j,question,options,correctIndex};
    });
    return {title:names[d]+' · '+new Date(startAt).toISOString().slice(0,10),subject:subjects[d],
      description:(d===6?'Mixed mathematics and physics':'Subject practice')+' • '+questions.length+' questions. Starts at 8 PM PKT. Practice format, not an official paper.',
      durationMinutes:questions.length*1.5,scheduleWindow:{startAt,endAt:startAt+3600000},questions};
  });
}