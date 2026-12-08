// T12: the tricky A2 words of the built-in deck. The basic levels (A1, A2) are out of study, but these A2 words stay,
// because a Polish speaker gets them wrong even when the word looks easy. Ids of the built-in deck (deck/list/a2.tsv).

// False friends: the word looks like a Polish one but means something else.
const FALSE_FRIENDS = [
  'actually', 'chef', 'billion', 'recipe', 'receipt', 'chemist', 'data', 'novel', 'confident', 'argue', 'pretend',
  'notice', 'audience', 'control', 'pass', 'familiar', 'sale', 'series', 'trainers', 'jumper', 'hardly', 'manage',
  'attend', 'expect', 'stranger', 'cheers', 'subway', 'smart',
]

// Pairs and grammar words that are easy to mix up.
const CONFUSING = [
  'desert', 'dessert', 'rise', 'raise', 'rob', 'steal', 'lie', 'worse', 'worst', 'less', 'least', 'effect', 'prize',
  'weigh', 'weight', 'except', 'accept', 'lonely', 'bored', 'excited', 'exciting', 'interested', 'whether', 'beside',
  'among', 'either', 'neither', 'although', 'though', 'however', 'unless', 'instead', 'otherwise', 'anybody',
  'suppose', 'wish', 'mind', 'shall', 'ought', 'lead',
]

// Nouns without a plural (or with an odd one).
const UNCOUNTABLE = ['advice', 'news', 'furniture', 'luggage', 'equipment', 'sheep']

// Words with a second meaning that is easy to miss.
const SECOND_MEANING = [
  'coach', 'patient', 'match', 'rest', 'fair', 'fairly', 'tablet', 'couple', 'chip', 'boot', 'rare', 'interest',
  'degree', 'course', 'date', 'case', 'branch', 'stress', 'treat',
]

// British and American spelling.
const SPELLING = ['practice', 'programme', 'program', 'licence']

export const TRICKY_A2 = new Set([...FALSE_FRIENDS, ...CONFUSING, ...UNCOUNTABLE, ...SECOND_MEANING, ...SPELLING])
