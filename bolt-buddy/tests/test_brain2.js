// node tests/test_brain2.js -> the ULTIMATE understanding: new intents, yes/no/maybe forms, "again/stop", feelings, markers
// (do you like X / what does a X say / my favorite X is Y / what's your favorite X), toddler spellings, games by voice.
const path = require('path');
const B = require(path.join(__dirname, '../js/brain.js'));
let ok = 0, bad = [];
// [text, "intent" or "intent:slot", {marks to expect}, ctx]
const CASES = [
  // --- where / how old / how are you / doing
  ['where are you', 'whereru'], ['where you bolt', 'whereru'], ['wheres bolt', 'whereru'], ['where did you go', 'whereru'], ['come out bolt', 'whereru'],
  ['how old are you', 'howold'], ['how old you', 'howold'], ['how old is bolt', 'howold'],
  ['how are you', 'howru'], ['how you today', 'howru'], ['are you okay', 'howru'], ['how was your day', 'howru'],
  ['what are you doing', 'whatdoing'], ['what you doing', 'whatdoing'], ['whatcha doing', 'whatdoing'],
  ['whats your name', 'name_q'], ['who are you', 'name_q'], ['what you name', 'name_q'],
  // --- again / stop / done / maybe
  ['again', 'again'], ['do it again', 'again'], ['one more time', 'again'], ['more please', 'again'], ['again again', 'again'], ['play again', 'again'],
  ['stop', 'stop'], ['stop it', 'stop'], ['stop stop', 'stop'], ['hold on', 'stop'], ['be quiet', 'stop'], ['no more', 'stop'],
  ['i did it', 'done'], ['all done', 'done'], ['i found it', 'done'], ['done', 'done'], ['i got it', 'done'],
  ['maybe', 'maybe'], ['i dont know', 'maybe'], ['dunno', 'maybe'], ['not sure', 'maybe'],
  // --- yes / no in many forms
  ['yes', 'yes'], ['yeah', 'yes'], ['yep', 'yes'], ['uh huh', 'yes'], ['yes please', 'yes'], ['okay', 'yes'], ['sure', 'yes'], ['of course', 'yes'], ['yeah yeah', 'yes'], ['i want to', 'yes'], ['lets go', 'yes'], ['im ready', 'yes'],
  ['no', 'no'], ['nope', 'no'], ['no no no', 'no'], ['no thank you', 'no'], ['nah', 'no'], ['not now', 'no'], ['i dont want to', 'no'], ['uh uh', 'no'], ['nuh uh', 'no'], ['not yet', 'no'],
  // --- feelings
  ['im sad', 'sad'], ['i am sad', 'sad'], ['so sad', 'sad'], ['im crying', 'sad'], ['i feel sad', 'sad'],
  ['im scared', 'scared'], ['scary monster', 'scared'], ['i see a ghost', 'scared'], ['its dark', 'scared'], ['im afraid', 'scared'],
  ['im hungry', 'hungry'], ['i want a snack', 'hungry'], ['im thirsty', 'hungry'], ['hungwy', 'hungry'],
  ['im tired', 'tired'], ['so tired', 'tired'], ['im sleepy', 'tired'], ['i want to sleep', 'tired'],
  ['im mad', 'mad'], ['im angry', 'mad'], ['grrr', 'mad'], ['no fair', 'mad'],
  ['im happy', 'happy'], ['yay', 'happy'], ['im so happy', 'happy'],
  ['ouch', 'hurt'], ['it hurts', 'hurt'], ['boo boo', 'hurt'], ['i fell down', 'hurt'], ['owie', 'hurt'],
  ['i miss mommy', 'miss'], ['i want my daddy', 'miss'], ['where is mommy', 'miss'], ['i want mommy', 'miss'],
  ['im bored', 'bored'], ['so bored', 'bored'], ['nothing to do', 'bored'],
  // --- tough moments (Anton 02:23): 3+ phrasings each
  ['i hate this', 'mad'], ['im so angry', 'mad'], ['no fair', 'mad'], ['im so mad', 'mad'],
  ['im upset', 'sad'], ['i want to cry', 'sad'], ['i wanna cry', 'sad'], ['im crying', 'sad'],
  ['theres a monster', 'scared'], ['im afraid', 'scared'], ['i had a bad dream', 'scared'],
  ['i got hurt', 'hurt'], ['ow', 'hurt'], ['it hurts', 'hurt'], ['my tummy hurts', 'hurt'],
  ['im lonely', 'lonely'], ['nobody plays with me', 'lonely'], ['no one plays with me', 'lonely'], ['i have no friends', 'lonely'],
  ['i cant do it', 'frustrated'], ['its too hard', 'frustrated'], ['its not working', 'frustrated'], ['i give up', 'frustrated'],
  ['im sleepy', 'tired'], ['i need a nap', 'tired'], ['i dont wanna', 'tired'],
  ['he took my toy', 'jealous'], ['thats mine', 'jealous'], ['give it back', 'jealous'], ['she took my toy', 'jealous'],
  ['i messed up', 'embarrassed'], ['im bad', 'embarrassed'], ['oops i broke it', 'embarrassed'], ['its my fault', 'embarrassed'],
  ['she hit me', 'grownup'], ['he hit me', 'grownup'], ['tell a secret', 'grownup'], ['i have a secret', 'grownup'], ['im lost', 'grownup'],
  ['im thirsty', 'hungry'], ['im so hungry', 'hungry'], ['i want water', 'hungry'],
  ['im proud', 'proud'], ['look what i made', 'proud'], ['i did it myself', 'proud'], ['im brave', 'proud'], ['im so excited', 'happy'], ['yay', 'happy'],
  // --- sleep / goodnight / bye
  ['night night', 'sleep'], ['goodnight', 'sleep'], ['go to sleep', 'sleep'], ['bedtime', 'sleep'], ['nap time', 'sleep'],
  ['bye bye', 'bye'], ['goodbye', 'bye'], ['see you later', 'bye'],
  // --- markers
  ['do you like dogs', 'animal:dog', { likeq: true }], ['do you like pizza', 'food:pizza', { likeq: true }], ['you like cookies', 'food:cookie', { likeq: true }], ['do you love blue', 'color:blue', { likeq: true }],
  ['do you like trains', 'thing:train', { likeq: true }],
  ['what does the cow say', 'animal:cow', { says: true }], ['what does a dog say', 'animal:dog', { says: true }], ['what does the duck say', 'animal:duck', { says: true }], ['what does a lion say', 'animal:lion', { says: true }], ['what the pig say', 'animal:pig', { says: true }],
  ['my favorite color is blue', 'color:blue', { myfav: true }], ['i love pizza', 'food:pizza', { myfav: true }], ['i like dinosaurs', 'animal:dinosaur', { myfav: true }], ['i love my doggy', 'animal:dog', { myfav: true }],
  ['whats your favorite color', 'favorite', { favq: true }, 'color'], ['whats your favorite animal', 'favorite', { favq: true }, 'animal'], ['whats your favorite food', 'favorite', { favq: true }, 'food'], ['what is your favorite game', 'favorite', { favq: true }, 'game'],
  // --- numbers (counting)
  ['five', 'numbers:5'], ['two', 'numbers:2'], ['ten', 'numbers:10'], ['one two three', 'numbers:3'], ['count to ten', 'numbers:10'],
  // --- games by voice
  ['play i spy', 'game:spy'], ['lets play animal sounds', 'game:animals'], ['bolt says', 'game:simon'], ['simon says', 'game:simon'], ['tea party', 'game:pretend'], ['pretend', 'game:pretend'], ['silly or real', 'game:silly'],
  ['freeze dance', 'game:freeze'], ['peekaboo', 'game:peek'], ['i want to play rocket ride', 'game:rocket'], ['play gobble', 'game:gobble'], ['lets play', 'play'], ['wanna play', 'play'], ['pway wif me', 'play'],
  ['knock knock', 'knock'], ['tell me a joke', 'funny'],
  // --- who is bolt / affection / praise / thanks (regression)
  ['i love you', 'affection'], ['be my fwend', 'affection'], ['give me a hug', 'affection'], ['good job', 'praise'], ['fank you', 'thanks'], ['thank you bolt', 'thanks'], ['wobot', 'bolt'],
  // --- toddler spellings of the slots
  ['dinosoar', 'animal:dinosaur'], ['doggy', 'animal:dog'], ['kitty', 'animal:cat'], ['moo', 'animal:cow'], ['quack', 'animal:duck'], ['woof woof', 'animal:dog'], ['oink', 'animal:pig'],
  ['wed', 'color:red'], ['bwue', 'color:blue'], ['gween', 'color:green'], ['puhpwe', 'color:purple'], ['pink', 'color:pink'],
  ['cookie', 'food:cookie'], ['ice cweam', 'food:icecream'], ['nana', 'food:banana'], ['pizza', 'food:pizza'],
  ['twuck', 'thing:truck'], ['choo choo', 'thing:train'], ['bubbles', 'thing:bubbles'], ['mommy', 'thing:mommy'],
];
for (const [t, exp, marks, cat] of CASES) {
  const r = B.classify(t, { kid: 'sam', bot: 'bolt' });
  const got = r.intent ? r.intent + (r.slot ? ':' + r.slot : '') : 'none';
  let pass = got === exp;
  if (marks) for (const k in marks) if (!(r.marks && r.marks[k])) pass = false;
  if (cat && r.cat !== cat) pass = false;
  if (pass) ok++; else bad.push([t, exp, got, JSON.stringify(r.marks), r.cat]);
}
const rate = ok / CASES.length;
console.log(`new-intent toddler phrases: ${ok}/${CASES.length} = ${(rate * 100).toFixed(1)}%`);
for (const b of bad) console.log('  MISS', JSON.stringify(b));
// expectation contexts: inside a game a yes/no/colour/any answer is read in context
const E = (t, exp) => B.classify(t, { expect: exp });
const checks = [
  ['yn: "yeah" while asked yes/no', E('yeah', { yn: true }).intent === 'yes'],
  ['yn: "nope" while asked yes/no', E('nope', { yn: true }).intent === 'no'],
  ['classify never throws on junk', (() => { try { for (const j of ['', ' ', '###', 'a'.repeat(500), '[unk]', null, undefined, 123]) B.classify(j, {}); return true; } catch (e) { return false; } })()],
  ['grammar has the new words and ends with [unk]', (() => { const g = B.grammarPhrases('sam', 'bolt'); return ['where are you', 'how old are you', 'again', 'stop', 'knock knock', 'i spy', 'bolt says'].every(x => g.includes(x)) && g[g.length - 1] === '[unk]'; })()],
  ['grammar is not absurdly large (decoder stays fast)', B.grammarPhrases('sam', 'bolt').length < 950],
];
let fail = 0; for (const [n, v] of checks) { console.log((v ? 'PASS ' : 'FAIL ') + n); if (!v) fail++; }
console.log(`brain2: ${ok + checks.length - fail}/${CASES.length + checks.length} passed`);
if (rate < .93 || fail) process.exit(1);
