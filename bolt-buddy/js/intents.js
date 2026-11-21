'use strict';
// Bolt Buddy v2 - what Bolt understands. Single source for the speech grammar (vosk), the intent classifier and the tests.
// Every phrase uses real English words (vosk only knows its own lexicon); toddler pronunciations ("wobot", "hungwy", "pway",
// "fank you") are handled by (1) vosk's grammar mode snapping sounds to the nearest listed word and (2) brain.js toddlerKey()
// fuzzy matching. NEAR lists real words that toddler speech gets decoded as (found by kid_test.py on synthetic toddler audio).
(function (root) {
  const I = {
    // ---- conversation basics ----
    greet: { p: 3, ph: ['hi', 'hello', 'hey', 'howdy', 'good morning', 'hi there', 'hello there', 'hey there', 'what up', 'hi friend', 'yo', 'hi bolt', 'hello bolt', 'hey bolt', 'hi robot', 'hey robot', 'hello robot'] },
    name_q: { p: 6, ph: ['your name', 'you name', 'whats you name', 'what you name', 'whats your name', 'what is your name', 'what your name', 'who are you', 'who you'] },
    my_name: { p: 6, ph: ['my name', 'my name is', 'i am', 'im', 'me'] },          // only counts when followed by the kid's name (brain.js)
    play: { p: 7.5, ph: ['play', 'lets play', 'play with me', 'wanna play', 'wanna play with me', 'want to play', 'want to play with me', 'come play', 'come play with me', 'play with me bolt', 'lets play bolt', 'play a game', 'game', 'games', 'can we play', 'you wanna play', ['with me', 7], ['with me bolt', 7.5], ['fun', 3], ['come on', 3]] },
    yes: { p: 2.5, ph: ['yes', 'yeah', 'yep', 'yup', 'uh huh', 'okay', 'ok', 'sure', 'yes please', 'yay yes', 'yes yes', 'yeah yeah', 'of course', 'i do', 'i can', 'i will', 'i want to', 'lets do it', 'ready', 'im ready', 'lets go', 'right', 'correct', 'that right', 'please'] },
    no: { p: 2.5, ph: ['no', 'nope', 'no no', 'no no no', 'nah', 'no thank you', 'no thanks', 'not now', 'dont want to', 'i dont want to', 'i dont', 'no way', 'uh uh', 'nuh uh', 'nope nope', 'not yet', 'never', 'wrong', 'thats wrong', 'you wrong'] },
    maybe: { p: 3, ph: ['maybe', 'i dont know', 'dont know', 'dunno', 'not sure', 'i guess', 'hmm', 'um'] },
    done: { p: 3.2, ph: ['done', 'all done', 'i did it', 'i did', 'finished', 'found it', 'i found it', 'i got it', 'got it', 'i see it', 'i see', 'look i did it'] },
    // affection: "wanna be my friend?", "I love you" -> always a warm, heartfelt answer (beats everything except hurt feelings)
    affection: { p: 8.5, ph: ['love you', 'i love you', 'love you bolt', 'i love you bolt', 'love you robot', 'i love you so much', 'love you too',
      'be my friend', 'wanna be my friend', 'want to be my friend', 'will you be my friend', 'you my friend', 'are you my friend', 'you are my friend', 'my friend', 'best friend', 'my best friend', 'best friends', 'friends',
      'my buddy', 'are you my buddy', 'you my buddy', 'be my buddy', 'buddy', 'hug', 'hugs', 'give me a hug', 'big hug', 'hug me', 'i hug you', 'kiss', 'kisses', 'cuddle', ['love', 4],
      // decoded shapes of "be my fwend" / "you my fwend" / "wuv you so much" in kid_audio_eval.py (the "fwend" often comes out as another word)
      ['be my', 9.2], ['you my', 9.2], ['my best', 9.2], ['you so much', 8.6], ['give me a', 8.4], ['my airplane', 9.2], ['my airplanes', 9.2]] },
    bye: { p: 7, ph: ['bye', 'bye bye', 'goodbye', 'good bye', 'see you', 'see you later', 'later'] },
    sleep: { p: 8, ph: ['night night', 'good night', 'goodnight', 'sleep', 'sleepy', 'go to sleep', 'bedtime', 'bed time', 'time for bed', 'nap', 'nap time', 'night'] },
    what: { p: 4, ph: ['whats that', 'what is that', 'what that', 'what this', 'whats this', 'what is this', 'look', 'look at', 'look at that', 'see that', 'what'] },
    praise: { p: 3.6, ph: ['good job', 'great job', 'good boy', 'good robot', 'you are cool', 'so cool', 'cool', 'awesome', 'nice', 'you are funny', 'smart', 'you are smart', 'good', 'wow', 'amazing'] },
    thanks: { p: 4, ph: ['thank you', 'thanks', 'thank', 'thank you bolt'] },
    sorry: { p: 4, ph: ['sorry', 'oops', 'uh oh', 'oh no', 'whoops'] },
    help: { p: 3, ph: ['help', 'help me', 'can you help'] },
    whereru: { p: 6.5, ph: ['where are you', 'where you', 'where bolt', 'wheres bolt', 'where did you go', 'where are you bolt', 'come out', 'come out bolt'] },
    howold: { p: 6.5, ph: ['how old are you', 'how old you', 'how old', 'how old is bolt', 'your age', 'what is your age'] },
    howru: { p: 6, ph: ['how are you', 'how you', 'how are you today', 'how are you bolt', 'are you okay', 'you okay', 'are you ok', 'how is bolt', 'how was your day'] },
    whatdoing: { p: 6, ph: ['what are you doing', 'what you doing', 'what doing', 'whatcha doing', 'what are you doing bolt'] },
    bored: { p: 7, ph: ['bored', 'im bored', 'boring', 'so bored', 'nothing to do', 'nothing to play'] },
    again: { p: 7, ph: ['again', 'do it again', 'one more time', 'one more', 'more', 'more please', 'again again', 'do again', 'once more', 'again please', 'play again'] },
    stop: { p: 9, ph: ['stop', 'stop it', 'stop stop', 'wait', 'hold on', 'be quiet', 'shush', 'enough', 'no more', 'quiet'] },
    tired: { p: 9, ph: ['tired', 'im tired', 'so tired', 'im sleepy', 'i am sleepy', 'i want to sleep', 'i want my bed', 'sleepy time'] },
    miss: { p: 9.2, ph: ['miss mommy', 'miss daddy', 'i miss mommy', 'i miss daddy', 'want mommy', 'want daddy', 'i want mommy', 'i want daddy', 'i want my mommy', 'i want my daddy', 'where is mommy', 'where is daddy', 'i miss my mommy', 'i miss my daddy'] },
    hurt: { p: 9.1, ph: ['ouch', 'owie', 'owwie', 'boo boo', 'it hurts', 'i got hurt', 'i fell', 'i fell down', 'my knee', 'hurt', 'i bumped', 'bonk'] },
    knock: { p: 7, ph: ['knock knock', 'knock', 'tell me a knock knock joke', 'knock knock joke'] },
    favorite: { p: 6.5, ph: ['your favorite', 'you favorite', 'whats your favorite', 'what is your favorite', 'what your favorite', 'what you like', 'what do you like'] },
    // ---- actions ----
    dance: { p: 5, ph: ['dance', 'dancing', 'dances', 'dans', 'lets dance', 'dance party', 'wiggle', 'shake it', 'boogie', 'spin', 'spin around'] },
    sing: { p: 5, ph: ['sing', 'singing', 'song', 'sing a song', 'music', 'la la', 'la la la', 'sing song'] },
    song_jingle: { p: 7, ph: ['jingle bells', 'jingle bell', 'christmas song', 'sing jingle bells', 'sleigh bells', 'sing christmas'] },
    song_teeth: { p: 8, ph: ['brush teeth', 'brush my teeth', 'brush teeth song', 'teeth song', 'brushing teeth', 'time to brush', 'toothbrush'] },
    song_cleanup: { p: 8, ph: ['clean up', 'clean up song', 'cleanup', 'tidy up', 'put toys away', 'pick up toys'] },
    song_nice: { p: 8, ph: ['play nice', 'play nice song', 'be nice', 'kind hands', 'sharing song', 'share'] },
    song_breathe: { p: 8, ph: ['breathe', 'calm down', 'calm down song', 'breathing song', 'take a breath', 'deep breath', 'breathe song'] },
    song_snowbot: { p: 7, ph: ['snow robot', 'snow robot song', 'snowman song', 'snow song', 'winter song'] },
    song_santa: { p: 7, ph: ['santa song', 'santa is coming', 'santa claus song', 'sing santa'] },
    song_birthday: { p: 7, ph: ['happy birthday', 'birthday song', 'sing happy birthday', 'its my birthday', 'my birthday'] },
    jump: { p: 5, ph: ['jump', 'jumping', 'jumps', 'bounce', 'bouncy', 'hop', 'jump up', 'jump jump', 'up up'] },
    rocket: { p: 5, ph: ['rocket', 'rockets', 'space', 'blast off', 'blast', 'fly', 'flying', 'spaceship', 'moon', 'zoom', 'astronaut', 'to the moon'] },
    funny: { p: 5, ph: ['funny', 'joke', 'jokes', 'tell me a joke', 'silly', 'be silly', 'laugh', 'haha', 'hehe', 'tickle', 'tickles', 'be funny', 'giggle', 'boop'] },
    // ---- feelings (always win: Bolt answers feelings first) ----
    happy: { p: 3.4, ph: ['happy', 'im happy', 'i am happy', 'yay', 'hooray', 'excited', 'so happy', 'having fun'] },
    sad: { p: 9, ph: ['sad', 'im sad', 'i am sad', 'so sad', 'crying', 'cry', 'i miss', 'lonely', 'i feel sad', 'not happy'] },
    mad: { p: 9, ph: ['mad', 'im mad', 'angry', 'grumpy', 'grrr', 'frustrated', 'no fair'] },
    scared: { p: 9, ph: ['scared', 'im scared', 'scary', 'afraid', 'spooky', 'monster', 'monsters', 'ghost', 'dark'] },
    hungry: { p: 5, ph: ['hungry', 'im hungry', 'eat', 'eating', 'food', 'snack', 'yummy', 'yum', 'yum yum', 'lunch', 'dinner', 'breakfast', 'drink', 'thirsty'] },
    numbers: { p: 2, ph: ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'count', 'numbers'] },
    colors: { p: 4.5, ph: ['color', 'colors', 'colour', 'colours', 'favorite color', 'my favorite color'] },
    animals: { p: 4.5, ph: ['animal', 'animals', 'favorite animal', 'zoo', 'farm'] },
    bolt: { p: 1, ph: ['bolt', 'robot', 'bolt buddy', 'robot buddy'] },
    kid: { p: 1, ph: [] },     // the child's own name is added at run time (brain.js buildLex) once it is known
  };
  // ---- slot words: Bolt reacts to the specific thing and remembers favorites this session ----
  const COLOR = {
    red: ['red'], blue: ['blue'], green: ['green'], yellow: ['yellow'], orange: ['orange'], purple: ['purple'], pink: ['pink'],
    black: ['black'], white: ['white'], rainbow: ['rainbow', 'rainbows'], gold: ['gold', 'golden'],
  };
  const ANIMAL = {
    dog: ['dog', 'dogs', 'doggy', 'doggie', 'puppy', 'puppies', 'woof', 'woof woof'], cat: ['cat', 'cats', 'kitty', 'kitten', 'kitties', 'meow'],
    dinosaur: ['dinosaur', 'dinosaurs', 'dino', 't rex', 'roar'], lion: ['lion', 'lions'], tiger: ['tiger', 'tigers'], bear: ['bear', 'bears', 'teddy'],
    cow: ['cow', 'cows', 'moo'], pig: ['pig', 'pigs', 'piggy', 'oink'], duck: ['duck', 'ducks', 'ducky', 'quack'], horse: ['horse', 'horses', 'horsey', 'pony', 'neigh'],
    monkey: ['monkey', 'monkeys'], elephant: ['elephant', 'elephants'], shark: ['shark', 'sharks', 'baby shark'], bunny: ['bunny', 'bunnies', 'rabbit'],
    bird: ['bird', 'birds', 'birdie', 'tweet'], fish: ['fish', 'fishy'], frog: ['frog', 'froggy', 'ribbit'], snake: ['snake', 'snakes'],
    unicorn: ['unicorn', 'unicorns'], dragon: ['dragon', 'dragons'], owl: ['owl', 'hoot'], bee: ['bee', 'bees', 'buzz'],
  };
  const FOOD = {
    cookie: ['cookie', 'cookies'], apple: ['apple', 'apples'], banana: ['banana', 'bananas', 'nana'], pizza: ['pizza'], icecream: ['ice cream'],
    milk: ['milk'], juice: ['juice'], cheese: ['cheese'], noodles: ['noodles', 'spaghetti', 'pasta'], cake: ['cake', 'cupcake'], candy: ['candy'],
    chicken: ['chicken nuggets', 'nuggets'], strawberry: ['strawberry', 'strawberries'], grapes: ['grapes'], bolts: ['nuts and bolts'],
  };
  const THING = {
    truck: ['truck', 'trucks', 'fire truck', 'monster truck', 'dump truck'], car: ['car', 'cars', 'race car', 'vroom', 'vroom vroom'], train: ['train', 'trains', 'choo choo'],
    ball: ['ball', 'balls'], bubbles: ['bubbles', 'bubble'], boat: ['boat', 'boats'], airplane: ['airplane', 'plane', 'airplanes'], bus: ['bus', 'school bus'],
    tractor: ['tractor'], book: ['book', 'books', 'story'], blocks: ['blocks', 'block', 'lego', 'legos'], mommy: ['mommy', 'mom', 'mama', 'mother'],
    daddy: ['daddy', 'dad', 'dada', 'papa'], baby: ['baby'], bath: ['bath', 'bath time'], outside: ['outside', 'park', 'playground'], slide: ['slide', 'swing'],
    sun: ['sun', 'sunny'], star: ['star', 'stars'], superhero: ['superhero', 'super hero', 'spidey', 'spider', 'spiderman', 'batman'],   // any hero the child names -> Bolt's generic 'A superhero!' line
    brother: ['brother', 'klaus'], sister: ['sister'], toy: ['toy', 'toys'], snow: ['snow', 'snowman'], rain: ['rain'], potty: ['potty'],
  };
  const NUMBER = { 1: ['one'], 2: ['two'], 3: ['three'], 4: ['four'], 5: ['five'], 6: ['six'], 7: ['seven'], 8: ['eight'], 9: ['nine'], 10: ['ten'] };
  // category words for "what's your favorite ...?" / "my favorite ... is ..."
  const FAVCAT = { color: ['color', 'colors', 'colour', 'colours'], animal: ['animal', 'animals'], food: ['food', 'foods', 'snack', 'eat'], game: ['game', 'games', 'play'], song: ['song', 'songs', 'music'] };
  // Bolt's games (the play picker); "rocket" and "dance" also live here so a pick by voice launches the right thing
  const GAME = { gobble: ['gobble', 'bolt gobble', 'gobble gobble'], rocket: ['rocket ride', 'rocket'], hero: ['hero', 'mega bot', 'mega bot hero', 'jelly king', 'jelly', 'bonk'], dance: ['dance party', 'dance'],
    // Bolt's talking games (voice-only): "I spy", animal sounds, Bolt Says, pretend play, silly-or-real, counting, freeze dance, peekaboo, goodnight
    spy: ['i spy', 'spy', 'play i spy'], animals: ['animal sounds', 'animal sound', 'animal game'], simon: ['bolt says', 'simon says', 'copy me'],
    pretend: ['pretend', 'pretend play', 'rocket trip', 'tea party', 'tea time', 'dinosaur game', 'dino stomp', 'be a dinosaur'], silly: ['silly or real', 'real or silly', 'silly game'],
    count: ['count with me', 'counting', 'count fingers', 'fingers', 'count'], freeze: ['freeze dance', 'freeze'], peek: ['peekaboo', 'peek a boo', 'hide and seek', 'hide'] };
  // real words toddler speech tends to be decoded as -> the word the child most likely meant (from kid_test.py runs)
  const NEAR = {};
  // phrases still understood in text but NOT given to the speech engine: short greedy words that soaked up unclear toddler
  // speech in kid_audio_eval.py (e.g. "dance" -> "farm", "pway" -> "plane") and made Bolt answer the wrong thing
  const NOGRAM = ['um', 'hmm', 'hide', 'spy', 'boring', 'fingers', 'farm', 'zoo', 'wow', 'nice', 'good', 'plane', 'white', 'black', 'gold', 'golden', 'later', 'jelly', 'bonk', 'fun', 'come on', 'yo', 'me', 'im', 'i am', 'what', 'not', 'time', 'count', 'smart', 'dark', 'later', 'buzz', 'hoot', 'tweet', 'sun', 'rain', 'bee', 'owl', 'mom', 'dad', 'papa'];
  const exp = { INTENTS: I, COLOR, ANIMAL, FOOD, THING, GAME, NEAR, NOGRAM, NUMBER, FAVCAT };
  if (typeof module !== 'undefined' && module.exports) module.exports = exp; else Object.assign(root, exp);
})(typeof window !== 'undefined' ? window : globalThis);
