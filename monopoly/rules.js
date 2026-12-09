// Every player receives the same validated rules when the host starts the game.
export const DEFAULT_RULES = Object.freeze({
  startingCash:1500, salary:200, bail:50, rentMultiplier:1,
  auctions:true, freeParkingPot:false, doubleSalaryOnGo:false, evenBuilding:true,
  // Classic options that were missing: rent while on a Detour, the old income-tax choice,
  // the short game's dealt deeds and a round limit that ends on net worth.
  jailRent:true, incomeTax:'flat', dealProperties:0, roundLimit:0,
});

export const RULE_PRESETS = Object.freeze({
  classic:DEFAULT_RULES,
  quick:Object.freeze({...DEFAULT_RULES,startingCash:1000,salary:100,rentMultiplier:1.5}),
  generous:Object.freeze({...DEFAULT_RULES,startingCash:2500,salary:300,bail:25,freeParkingPot:true,doubleSalaryOnGo:true}),
  short:Object.freeze({...DEFAULT_RULES,dealProperties:2,roundLimit:20}),
});

export const RULE_CHOICES = Object.freeze({
  startingCash:[500,1000,1500,2000,2500,3000,5000],
  salary:[0,100,200,300,400,500],
  bail:[0,25,50,100,200],
  rentMultiplier:[0.5,1,1.5,2],
  incomeTax:['flat','choice'],
  dealProperties:[0,2,3,4],
  roundLimit:[0,10,20,30,50],
});

export function normalizeRules(options={}) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) throw new Error('Choose a valid rules configuration.');
  for (const key of Object.keys(options)) {
    if (!Object.hasOwn(DEFAULT_RULES,key)) throw new Error(`Unknown rule: ${key}.`);
  }
  const rules = {...DEFAULT_RULES,...options};
  for (const [key,value] of Object.entries(rules)) {
    if (RULE_CHOICES[key]) {
      if (!RULE_CHOICES[key].includes(value)) throw new Error(`Invalid ${key}: choose one of ${RULE_CHOICES[key].join(', ')}.`);
    } else if (typeof value !== 'boolean') throw new Error(`Invalid ${key}: use true or false.`);
  }
  return rules;
}
