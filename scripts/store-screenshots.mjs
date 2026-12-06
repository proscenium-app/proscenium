// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The Mac App Store's screenshots, made by machine from the shipped bundle,
 * and the Microsoft Store's with --pc.
 *
 *   bun run store:screenshots              # builds dist/, writes .store/screenshots/
 *   bun run store:screenshots -- --no-build  # dist/ as it is
 *   bun run store:screenshots -- --only board,export
 *   bun run store:screenshots -- --pc      # the PC's copy, into .store/screenshots-pc/
 *
 * --pc draws the Windows app: the page is given the record the Windows build
 * answers (`__PROSCENIUM_FIXTURE_PC__`, src/storage/ipc.ts), so shortcuts are
 * written Ctrl+…, and File Explorer, the Recycle Bin and this PC are named.
 * It is 1536 × 864 points at 125 percent, a common Windows scale: 1920 × 1080,
 * a size Partner Center takes for the desktop. Chromium on the build host draws
 * the interface in the Mac's system typeface, where Windows draws Segoe UI;
 * the script's own pages, in Courier Prime, are the same on both.
 *
 * It drives dist/ in headless Chromium on the app's own in-memory vault
 * (`__PROSCENIUM_FIXTURE__`), as smoke does, at 1440 × 900 points and twice
 * the pixels: 2880 × 1800, a 16:10 size App Store Connect accepts for the Mac.
 * The play on every page is Noël Coward's Hay Fever, as the app's sample play,
 * its tutorials and the format designer's preview are: written into that
 * vault beside its own plays before the folder is chosen, then opened from
 * the list (HAY_FEVER, below). Nothing reads a writer's play.
 *
 * The play lives in this file, not beside it: a release's store stage runs
 * this script as `main` has it against the release's own tree, where a file
 * added since would not be there.
 *
 * Each shot is a few steps through the app as a writer takes them, and fails
 * loudly when a step's control is not there, so a release whose screens moved
 * says which shot to mend instead of writing a picture of the wrong screen.
 */
import { chromium } from "playwright";
import { spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, extname, join, normalize } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = join(ROOT, "dist");
const args0 = process.argv.slice(2);
const PC = args0.includes("--pc");
const OUT = join(ROOT, ".store", PC ? "screenshots-pc" : "screenshots");
const PLAY = "Hay Fever";

/**
 * The script: seven passages of Hay Fever (first edition, Ernest Benn, 1925),
 * public domain in the United States, each in Coward's words and his order:
 * the opening of Act I, Judith's entrance, the tea that ends Act I, the
 * adverb game, the end of Act II, Sunday's breakfast and the end of the play.
 * His acts have no scenes, so the passages are numbered beats and never
 * titled. Layout only besides, as in the sample play
 * (src/workspace/sample-play.ts) and the designer's preview
 * (src/app/formats/sampler.ts): straight quotes; bracketed directions as
 * parentheticals, or as directions of their own after a speech; his
 * underlined words in italics; Sorel's poem as a lyric; speeches spoken at
 * once as dual dialogue, two at a time. The title page is his edition's: its
 * list of characters, in its order, by the names his cues call them (it adds
 * surnames, which Cast would read as nine more people who never speak); the
 * setting its list of acts gives; and the publisher it sends applications
 * for performing rights to. The play's language is British English, his
 * spelling. The scene summaries and the comment are the writer's notes, as
 * the cards, the sheets, the note and the logline below are: none of them is
 * a line of the play.
 */
const DRAFT = `Title: Hay Fever
Credit: a light comedy in three acts by
Author: Noël Coward
Source: Passages from the first edition (1925)
Draft date: June 1925
Contact:
    Ernest Benn Limited
    8 Bouverie Street, E.C. 4
    London
Setting: The hall of the Blisses' house at Cookham, in June.
Characters:
    JUDITH
    DAVID
    SOREL
    SIMON
    MYRA
    RICHARD
    JACKIE
    SANDY
    CLARA

# ACT ONE

## SCENE 1

= Sorel and Simon suspect their mother has asked someone down for the weekend.

The hall of DAVID BLISS's house is very comfortable and extremely untidy. There are several of SIMON's cartoons scattered about the walls, masses of highly coloured American and classical music strewn about the piano, and lots of flowers and comfortable furniture. A staircase ascends to a small balcony leading to the bedrooms, DAVID's study and SIMON's room. There is a door leading to the library down R. A service door above it under the stairs. There are French windows at back, and the front door on the L.

When the curtain rises it is about three o'clock on a Saturday afternoon in June.

SIMON, in an extremely dirty tennis shirt and baggy grey flannel trousers, is crouched in the middle of the floor, cutting out squares from cartridge paper.

SOREL, more neatly dressed, is stretched on the sofa, reading a very violently bound volume of poems which have been sent to her by an aspiring friend.

SOREL
Listen to this, Simon.
(she reads)
~Love's a Trollop stained with wine—
~Clawing at the breasts of Adolescence—
~Nuzzling, tearing, shrieking, beating—
~God, why were we fashioned so!

She laughs.

SIMON
The poor girl's potty.

SOREL
I wish she hadn't sent me the beastly book. I must say something nice about it.

SIMON
The binding's very dashing.

SOREL
She used to be such fun before she married that gloomy little man.

SIMON
She was always a fierce *poseuse*. It's so silly of people to try and cultivate the artistic temperament. *Au fond* she's just a normal, bouncing Englishwoman.

SOREL
You didn't shave this morning.

SIMON
I know I didn't, but I'm going to in a minute, when I've finished this.

SOREL
I sometimes wish we were more normal and bouncing, Simon.

SIMON
Why?

SOREL
I should like to be a fresh, open-air girl with a passion for games.

SIMON
Thank God you're not.

SOREL
It would be so soothing.

SIMON
Not in this house.

SOREL
Where's Mother?

SIMON
In the garden, practising.

SOREL
Practising?

SIMON
She's learning the names of the flowers by heart.

SOREL
What's she up to?

SIMON
I don't know.—Damn! that's crooked.

SOREL
I always distrust her when she becomes the Squire's lady.

SIMON
So do I.

SOREL
She's been at it hard all day—she tapped the barometer this morning.

SIMON
She's probably got a plan about impressing somebody.

SOREL
(taking a cigarette)
I wonder who.

SIMON
Some dreary, infatuated young man will appear soon, I expect.

SOREL
Not to-day? You don't think she's asked anyone down to-day, do you?

SIMON
I don't know. Has Father noticed anything?

SOREL
No; he's too immersed in work.

SIMON
Perhaps Clara will know.

SOREL
Yell for her.

SIMON
(calling)
Clara! Clara!...

SOREL
Oh, Simon, I *do* hope she hasn't asked anyone down to-day.

SIMON
Why? Have you?

SOREL
Yes.

SIMON
(crossly)
Why on earth didn't you tell me?

SOREL
I didn't think you'd care one way or another.

SIMON
Who is it?

SOREL
Richard Greatham.

SIMON
How exciting! I've never heard of him.

SOREL
I shouldn't flaunt your ignorance if I were you—it makes you look silly.

SIMON
(rising)
Well, that's done.

He rolls up the cartridge paper.

SOREL
Everybody's heard of Richard Greatham.

SIMON
(amiably)
How lovely for them.

SOREL
He's a frightfully well-known diplomatist—I met him at the Mainwarings' dance.

SIMON
He'll need all his diplomacy here.

SOREL
I warned him not to expect good manners, but I hope you'll be as pleasant to him as you can.

SIMON
(gently)
I've never met any diplomatists, Sorel, but as a class I'm extremely prejudiced against them. They're so suave and polished and debonair.

SOREL
You could be a little more polished without losing caste.

SIMON
Will he have the papers with him?

SOREL
What papers?

SIMON
(vaguely)
Oh, any papers.

SOREL
I wish you'd confine your biting irony to your caricatures, Simon.

SIMON
And I wish you'd confine your girlish infatuations to London, and not force them on your defenceless family.

SOREL
I shall keep him out of your way as much as possible.

SIMON
Do, darling.

Enter CLARA. She is a hot, round, untidy little woman.

SIMON
Clara, has Mother asked anyone down this week-end?

CLARA
I don't know, dear. There isn't much food in the house, and Amy's got toothache.

SOREL
I've got some oil of cloves somewhere.

CLARA
She tried that, but it only burnt her tongue. The poor girl's been writhing about in the scullery like one o'clock.

## SCENE 2

= Judith comes in from the garden. She and Sorel have each promised a guest the Japanese room.

Enter JUDITH from the garden. She is carrying an armful of flowers and wearing a tea-gown, a large garden hat, gauntlet gloves and goloshes.

JUDITH
You look awfully dirty, Simon. What have you been doing?

SIMON
(nonchalantly)
Not washing very much.

JUDITH
You should, darling, really. It's so bad for your skin to leave things about on it.

She proceeds to take off her goloshes.

SOREL
Clara says Amy's got toothache.

JUDITH
Poor dear! There's some oil of cloves in my medicine cupboard. Who is Amy?

SOREL
The scullery-maid, I think.

JUDITH
How extraordinary! She doesn't look Amy a bit, does she? Much more Flossie.—Give me a cigarette.

SOREL gives her a cigarette and lights it.

JUDITH
Delphiniums are those stubby red flowers, aren't they?

SIMON
No, darling, they're tall and blue.

JUDITH
Yes, of course. The red ones are somebody's name—Asters, that's it. I knew it was something opulent. I do hope Clara has remembered about the Japanese room.

SOREL
Japanese room!

JUDITH
Yes; I told her to put some flowers in it and take Simon's flannels out of the wardrobe drawer.

SOREL
So did I.

JUDITH
(ominously)
Why?

SOREL
(airily)
I've asked Richard Greatham down for the week-end—I didn't think you'd mind.

JUDITH
Mind! How dared you do such a thing?

SOREL
He's a diplomatist.

JUDITH
That makes it much worse. We must wire and put him off at once.

SOREL
It's too late.

JUDITH
Well, we'll tell Clara to say we've been called away.

SOREL
That would be extremely rude, and, anyhow, I *want* to see him.

JUDITH
You mean to stand there in cold blood and tell me you've asked a complete stranger down for the week-end, and that you want to see him!

SOREL
I've often done it before.

JUDITH
I fail to see how that helps matters. Where's he going to sleep?

SOREL
The Japanese room.

JUDITH
Oh, no, he isn't—Sandy Tyrell is sleeping in it.

SIMON
There now! What did I tell you?

[[Simon has asked Myra down too. Let him hold it back a little longer.]]

## SCENE 3

= Four guests at tea, and nothing anyone can think of to say.

SOREL
Father, this is Mr. Greatham.

DAVID
How are you? When did you arrive?

RICHARD
This afternoon.

DAVID
Good. Have some tea.

He begins to pour it out.

DAVID
Everyone had better put their own sugar and milk in, or we shall get muddled. Where's your mother, Simon?

SIMON
She was last seen in the punt.

DAVID
How extraordinary! She can't punt.

SOREL
Sandy Tyrell's with her.

DAVID
Oh, well, she'll be all right then. Who is he?

SOREL
I don't know.

DAVID
Do sit down, everybody.

Enter JUDITH and SANDY from the garden.

JUDITH
There's going to be a thunderstorm. I felt sick this morning. This is Sandy Tyrell—Everybody——

RICHARD
(shaking hands)
How-do-you-do.

SOREL
Mother, I want you to meet Mr. Greatham.

JUDITH
Oh, yes. You were here before, weren't you?

SIMON
Before *what*, darling?

JUDITH
Before I went out in the punt. There was somebody else here too—a fair girl——

She sees JACKIE.

JUDITH
Oh, there you are. How-do-you-do. Sit down, Sandy, and eat anything you want. Give Sandy some bread-and-butter, Simon.

Everybody sits down.

SIMON
(ungraciously)
Here you are.

SANDY
Thanks.

There is a long pause; then MYRA and RICHARD speak together.

RICHARD
How far are you from Maidenhead exactly?

MYRA ^
What a pity it's raining—we might have had some tennis——

They both stop, to let the other go on. There is another terrible silence.

MYRA
I adore the shape of this hall—it's so——

RICHARD ^
The train was awfully crowded coming down——

They both stop again, and there is another dead silence, during which

> THE CURTAIN SLOWLY FALLS.

# ACT TWO

## SCENE 1

= After dinner, the family explains a game, all at once.

It is after dinner on the Saturday evening.

Everyone is talking and arguing.

The following scene should be played with great speed.

SIMON
Who'll go out?

SOREL
I don't mind.

SIMON
No; you always guess it too quickly.

JACKIE
What do we have to do?

JUDITH
Choose an adverb, and then——

SIMON
Someone goes out, you see, and comes in, and you've chosen a word among yourselves, and she or he or whoever it is asks you some sort of question and you have to——

SOREL
Not an ordinary question, Simon; they have to ask them to do something in the manner of the word, and then——

SIMON
Then, you see, you act whatever it is——

SOREL
The answer to the question, you see?

RICHARD
(apprehensively)
What sort of thing is one expected to do?

JUDITH
Quite usual things, like reciting "If," or playing the piano——

RICHARD
I can't play the piano.

SIMON
Never mind; you can fake it, as long as it conveys an idea of the word.

JACKIE
The word we've all thought of?

SOREL
(impatient)
Yes, the word we've chosen when whoever it is is out of the room.

JACKIE
I'm afraid I don't quite understand yet.

SIMON
Never mind; I'll explain. You see, someone goes out....

SOREL
I'll go out the first time, just to show her.

JUDITH
It's quite simple—all you have to do is just act in the manner of the word.

SOREL
Look here, everybody, I'm going out.

SIMON
All right; go on.

## SCENE 2

= Myra tells the family what she thinks of them, and they play it as a scene from Love's Whirlwind.

MYRA
(furiously)
Well, I'm not going to spare your feelings, or anyone else's. You're the most infuriating set of hypocrites I've ever seen. This house is a complete feather-bed of false emotions—you're posing, self-centred egotists, and I'm sick to death of you.

SIMON
Myra!

MYRA
Don't speak to me—I've been working up for this, only every time I opened my mouth I've been mowed down by theatrical effects. You haven't got one sincere or genuine feeling among the lot of you—you're artificial to the point of lunacy. It's a great pity you ever left the stage, Judith—it's your rightful home. You can rant and roar there as much as ever you like——

JUDITH
Rant and roar! May God forgive you!

MYRA
And let me tell you this——

SIMON
(interrupting)
I'm not going to allow you to say another word to Mother——

SOREL
You ought to be ashamed of yourself——

MYRA ^
Let me speak—I will speak——

DAVID
Look here, Myra——

JUDITH ^
This is appalling—appalling!

SOREL
You must be stark, staring mad——

MYRA ^
Never again—never as long as I live——

DAVID
You don't seem to grasp one thing that——

SIMON ^
Why are you behaving like this, anyhow?

In the middle of the pandemonium of everyone talking at once, RICHARD comes in from the garden. He looks extremely apprehensive, imagining that the noise is the outcome of JUDITH's hysterical confession of their lukewarm passion. He goes to JUDITH's side, summoning all his diplomatic forces. At his entrance everyone stops talking.

RICHARD
(with forced calm)
What's happened? Is this a game?

JUDITH's face gives a slight twitch; then with a meaning look at SOREL and SIMON, she answers him.

JUDITH
(with spirit)
Yes, and a game that must be played to the finish!

SIMON
(grasping the situation)
Zara! What does this mean?

JUDITH
(in bell-like tones)
So many illusions shattered—so many dreams trodden in the dust——

DAVID
(collapsing on to the sofa in hysterics)
Love's whirlwind! Dear old Love's whirlwind!

SOREL
I don't understand. You and Victor—My God!

JUDITH
Hush! Isn't that little Pam crying——?

SIMON
(savagely)
She'll cry more, poor mite, when she realises her mother is a—a——

JUDITH
(shrieking)
Don't say it! Don't say it!

SOREL
Spare her that.

JUDITH
I've given you all that makes life worth living—my youth, my womanhood, and now my child. Would you tear the very heart out of me? I tell you, it's infamous that men like you should be allowed to pollute Society. You have ruined my life. I have nothing left—nothing. God in heaven, where am I to turn for help....

SOREL
(through clenched teeth)
Is this true? Answer me—is this true?

JUDITH
(wailing)
Yes, yes!

SOREL
(springing at SIMON)
You cur!!!

JUDITH
(rushing between them)
Don't strike! He is your father!

She totters and falls in a dead faint.

MYRA, JACKIE, RICHARD and SANDY look on, dazed and aghast.

> CURTAIN.

# ACT THREE

## SCENE 1

= Sunday breakfast. Sandy and Jackie, alone, compare notes on the family.

It is Sunday morning, about ten o'clock. There are various breakfast dishes on a side table, and a big table is laid down centre.

SANDY appears at the top of the stairs. On seeing no one about, he comes down quickly and furtively helps himself to eggs and bacon and coffee, and seats himself at the table. He eats very hurriedly, casting occasional glances over his shoulder. A door bangs somewhere upstairs, which terrifies him; he chokes violently. When he has recovered, he tears a bit of toast from a rack, butters it and marmalades it, and crams it into his mouth. Then, hearing somebody approaching, he darts into the library.

JACKIE comes downstairs timorously; her expression is dismal, to say the least of it. She looks miserably out of the window at the pouring rain, then, assuming an air of spurious bravado, she helps herself to some breakfast and sits down and looks at it. After one or two attempts to eat it, she bursts into tears.

SANDY opens the library door a crack, and peeps out. JACKIE, seeing the door move, screams. SANDY re-enters.

JACKIE
Oh, it's only you—you frightened me!

SANDY
What's the matter?

JACKIE
(sniffing)
Nothing.

SANDY
I say, don't cry.

JACKIE
I'm not crying.

SANDY
You were—I heard you.

JACKIE
It's this house. It gets on my nerves.

SANDY
I don't wonder—after last night.

JACKIE
What were you doing in the library just now?

SANDY
Hiding.

JACKIE
Hiding?

SANDY
Yes; I didn't want to run up against any of the family.

JACKIE
I wish I'd never come. I had horrible nightmares with all those fearful dragons crawling across the wall.

SANDY
Dragons?

JACKIE
Yes; I'm in a Japanese room—everything in it's Japanese, even the bed.

SANDY
How awful!

JACKIE
I believe they're all mad, you know.

SANDY
The Blisses?

JACKIE
Yes—they must be.

SANDY
I've been thinking that too.

JACKIE
Do you suppose they know they're mad?

SANDY
No; people never do.

## SCENE 2

= The family quarrels over David's novel while the guests creep out with their bags.

DAVID
(rising)
I'll never attempt to read any of you anything again as long as I live. You're not a bit interested in my work, and you don't give a damn whether I'm a success or a failure.

JUDITH
You're dead certain to be a failure if you cram your books with inaccuracies.

DAVID
(hammering the table with his fist)
*I am not inaccurate!*

JUDITH
Yes, you are; and you're foul-tempered and spoilt.

DAVID
Spoilt! I like that! Nobody here spoils me—you're the most insufferable family to live with——

JUDITH
Well, why in Heaven's name don't you go and live somewhere else?

DAVID
There's gratitude!

JUDITH
Gratitude for what, I'd like to know?

SOREL
Mother, keep calm.

JUDITH
Calm! I'm furious.

DAVID
What have you got to be furious about? Everyone rushing round adoring you and saying how wonderful you are——

JUDITH
I am wonderful, Heaven knows, to have stood you for all these years.

SOREL
Mother, do sit down and be quiet.

SIMON
How dare you speak to Mother like that!

During this scene MYRA, JACKIE, RICHARD and SANDY creep downstairs, with their bags, unperceived by the family. They make for the front door.

JUDITH
(wailing)
Oh, oh! To think that my daughter should turn against me!

DAVID
Don't be theatrical.

JUDITH
I'm not theatrical—I'm wounded to the heart.

DAVID
Rubbish—rubbish—rubbish!

JUDITH
Don't you say Rubbish to me!

DAVID
I *will* say Rubbish!

SOREL
Ssshhh, Father!

SIMON ^
That's right! Be the dutiful daughter and encourage your father——

DAVID
Listen to me, Judith——

JUDITH ^
Oh, this is dreadful—dreadful!

SOREL
The whole thing doesn't really matter in the least——

SIMON ^
—to insult your mother——

DAVID
The Place de la Concorde——

JUDITH ^
I never realised how small you were, David. You're tiny——

The universal pandemonium is suddenly broken by the front door slamming. There is dead silence for a moment, then the noise of a car is heard.

SOREL runs and looks out of the window.

SIMON
There now!

SOREL
They've all gone!

JUDITH
(sitting down)
How very rude!

DAVID
(also sitting down)
People really do behave in the most extraordinary manner these days——

JUDITH
Come back and finish your breakfast, Sorel.

SOREL
All right.

She sits down.

SIMON
Toast, please, Sorel.

SOREL
(passing it to him)
Here.

JUDITH
Go on, David; I'm dying to hear the end——

DAVID
(reading)
"Jane Sefton, in her scarlet Hispano, swept out of the Rue Boissy d'Anglas into the Place Vêndome——"

JUDITH
I meant to tell you before, David—I've made a great decision.

DAVID
(amiably)
What is it?

JUDITH
I really am going to return to the stage!

> CURTAIN. <
`;

const id = (suffix) => `01JHAYFEVER00000000000${suffix}`;

/**
 * A scene's anchor, as src/fountain/heading-hash.ts makes it: the 64-bit
 * FNV-1a of its act-qualified heading.
 */
function headingHash(path) {
  let hash = 0xcbf29ce484222325n;
  for (const byte of new TextEncoder().encode(path))
    hash = ((hash ^ BigInt(byte)) * 0x100000001b3n) & 0xffffffffffffffffn;
  return hash.toString(16).padStart(16, "0");
}

/** Each scene's card: its heading, color, status, label and board note. */
const SCENES = [
  ["ACT ONE ▸ SCENE 1", "oxide", "draft", "setup", ""],
  ["ACT ONE ▸ SCENE 2", "oxide", "draft", "setup", "four guests, one Japanese room"],
  ["ACT ONE ▸ SCENE 3", "ink", "draft", "turn", "let the silences run long"],
  ["ACT TWO ▸ SCENE 1", "sea", "draft", "game", ""],
  ["ACT TWO ▸ SCENE 2", "ink", "outline", "turn", "the family's best performance"],
  ["ACT THREE ▸ SCENE 1", "amber", "outline", "aftermath", "the guests' verdict"],
  ["ACT THREE ▸ SCENE 2", "cream", "idea", "resolution", "end on Judith's announcement"],
];

/** A material file: its front matter, then its body. */
const sheet = (fields, body) =>
  `---\n${Object.entries(fields)
    .map(([k, v]) => `${k}: ${v}`)
    .join("\n")}\n---\n\n${body}\n`;

/**
 * Hay Fever as a Plays folder holds it, by path inside the play's folder:
 * the script; the play file, with a card for each scene; two character
 * sheets; a note; and a logline.
 */
const HAY_FEVER = {
  [`${PLAY}.fountain`]: DRAFT,
  [`${PLAY}.proscenium`]: `${JSON.stringify(
    {
      kind: "proscenium/play",
      schemaVersion: 1,
      id: id("PY01"),
      status: "drafting",
      logline:
        "Four guests come down to Cookham for the weekend, one asked by each of the Blisses, and by Sunday breakfast every one of them has crept away.",
      created: "2026-06-18T21:42:00Z",
      modified: "2026-06-18T22:10:13Z",
      generator: { app: "Proscenium", version: "1.0.0" },
      settings: {
        format: "stage-us-modern",
        language: "en-GB",
        sceneAnchors: "manifest",
        autosave: { debounceMs: 600, maxWaitMs: 2000 },
      },
      binder: [
        { id: id("SC01"), type: "script", path: `${PLAY}.fountain` },
        {
          id: id("FD01"),
          type: "folder",
          path: "Characters",
          children: [
            { id: id("CH01"), type: "character", path: "Characters/Judith.md" },
            { id: id("CH02"), type: "character", path: "Characters/Sorel.md" },
          ],
        },
        {
          id: id("FD02"),
          type: "folder",
          path: "Notes",
          children: [{ id: id("NT01"), type: "document", path: "Notes/Structure.md" }],
        },
        {
          id: id("FD03"),
          type: "folder",
          path: "Loglines",
          children: [{ id: id("DC01"), type: "document", path: "Loglines/Logline.md" }],
        },
      ],
      scripts: {
        [id("SC01")]: {
          scenes: SCENES.map(([heading, color, status, label, boardNote], ordinal) => ({
            id: id(`SN0${ordinal + 1}`),
            anchor: { ordinal, headingHash: headingHash(heading), embeddedId: null },
            card: { color, status, label, boardNote },
          })),
          orphans: [],
        },
      },
    },
    null,
    2,
  )}\n`,
  "Characters/Judith.md": sheet(
    {
      id: id("CH01"),
      type: "character",
      title: "Judith",
      tags: "[family, act-1, act-2, act-3]",
      created: "2026-06-18T21:50:00Z",
    },
    "# JUDITH\n\nJudith Bliss. A celebrated actress, retired from the stage and restless without it. Has asked Sandy Tyrell down for the weekend, and promised him the Japanese room.\n\n**Wants:** an audience, even at breakfast.\n**Habit:** plays a quarrel as a scene from Love's Whirlwind.\n**Ends:** going back to the stage.",
  ),
  "Characters/Sorel.md": sheet(
    {
      id: id("CH02"),
      type: "character",
      title: "Sorel",
      tags: "[family, act-1, act-2, act-3]",
      created: "2026-06-18T21:51:00Z",
    },
    "# SOREL\n\nSorel Bliss, nineteen. Wishes the family were more normal. Has asked Richard Greatham, a diplomatist, down for the weekend.\n\n**Wants:** good manners in the house, and Richard to herself.\n**Voice:** tries to be polite; loses her temper anyway.",
  ),
  "Notes/Structure.md": sheet(
    {
      id: id("NT01"),
      type: "note",
      title: "Structure",
      tags: "[outline]",
      created: "2026-06-18T21:55:00Z",
    },
    "# Structure notes\n\nThree acts, one weekend, one room: the hall of the Blisses' house at Cookham.\n\n- **Act I**, Saturday afternoon. Each of the family has asked someone down, and finds out about the others. Ends on the tea nobody can talk through.\n- **Act II**, Saturday evening. The adverb game, then Myra's outburst, which the family plays as a scene.\n- **Act III**, Sunday morning. The guests creep out while the family quarrels over breakfast.\n\nPassages for now, a numbered scene each.",
  ),
  "Loglines/Logline.md": sheet(
    {
      id: id("DC01"),
      type: "logline",
      title: "Logline",
      created: "2026-06-18T21:56:00Z",
    },
    "# Logline\n\nFour guests come down to Cookham for the weekend, one asked by each of the Blisses, and by Sunday breakfast every one of them has crept away.",
  ),
};

const args = process.argv.slice(2);
const only = args.includes("--only") ? args[args.indexOf("--only") + 1].split(",") : null;
const explore = args.includes("--explore");

if (!args.includes("--no-build")) {
  const built = spawnSync("bun", ["run", "build"], { cwd: ROOT, stdio: "inherit" });
  if (built.status !== 0) throw new Error("store-screenshots: the build failed");
}

const CSP = Object.entries(
  JSON.parse(readFileSync(join(ROOT, "src-tauri", "tauri.conf.json"), "utf8")).app.security.csp,
)
  .map(([directive, sources]) => `${directive} ${sources}`)
  .join("; ");
const MIME = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".svg": "image/svg+xml",
  ".dic": "text/plain",
  ".aff": "text/plain",
};

/** dist/ as the webview sees it, under the app's own content security policy. */
function serve() {
  return new Promise((resolve) => {
    const server = createServer(async (req, res) => {
      const path = decodeURIComponent((req.url ?? "/").split("?")[0]);
      const file = join(DIST, normalize(path === "/" ? "/index.html" : path));
      if (!file.startsWith(DIST)) return res.writeHead(403).end();
      try {
        const body = await readFile(file);
        res.writeHead(200, {
          "content-type": MIME[extname(file)] ?? "application/octet-stream",
          "content-security-policy": CSP,
        });
        res.end(body);
      } catch {
        res.writeHead(404).end("not found");
      }
    });
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

/**
 * Welcome, Hay Fever put in the sample Plays folder as if it were there
 * before launch, the folder chosen, the tutorial invitation set aside.
 */
async function toPlays(page) {
  await page.waitForSelector(".welcome", { timeout: 15000 });
  await page.evaluate(
    ([play, files]) => {
      for (const [rel, text] of Object.entries(files))
        window.__prosceniumQuietWrite(`${play}/${rel}`, text);
    },
    [PLAY, HAY_FEVER],
  );
  await page.getByRole("button", { name: /A folder I choose/ }).click();
  await page.waitForSelector(".vault-list", { timeout: 15000 });
  await page.waitForSelector(".tutorial-invitation");
  await page.getByRole("button", { name: "Skip for Now", exact: true }).click();
}

async function openPlay(page) {
  await toPlays(page);
  await page.locator(".playrow__title", { hasText: new RegExp(`^${PLAY}$`) }).click();
  await page.waitForSelector(".play-page", { timeout: 20000 });
}

/**
 * The page at rest: fonts in, layout settled. The status bar's folder path is
 * hidden, not rewritten: here it is the in-memory fixture's own path
 * ("/dev/sample-vault/…"), which no writer's Mac shows.
 */
async function settle(page) {
  await page.addStyleTag({ content: ".statusbar__path { visibility: hidden; }" });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(600);
}

/** A tab in the toolbar's surface switcher. */
async function surface(page, name) {
  await page.getByRole("tab", { name, exact: true }).click();
}

/** The script scrolled to a scene, by its row in the binder. */
async function toScene(page, nth) {
  await page
    .getByRole("treeitem", { name: /^SCENE / })
    .nth(nth)
    .click();
}

/**
 * A line of the script brought near the top of the window, `above` points
 * below the bar, with the caret in the line `caret`. The page view lays out in frames, and
 * a format just chosen moves every line, so it scrolls until the line stays put.
 */
async function scrollTo(page, text, caret, above = 190) {
  const place = () =>
    page.evaluate(
      ([text, above]) => {
        const line = [...document.querySelectorAll(".ProseMirror > *")].find(
          (el) => el.textContent.trim() === text,
        );
        if (!line) return null;
        // The box that scrolls: taller inside than out, and set to scroll. One
        // that only overflows takes no scrollTop, and the script itself is
        // such a box once its pages run past its foot.
        const scrolls = (el) =>
          el.scrollHeight > el.clientHeight && /auto|scroll/.test(getComputedStyle(el).overflowY);
        let box = line.parentElement;
        while (box && !scrolls(box)) box = box.parentElement;
        if (!box) return null;
        const off = line.getBoundingClientRect().top - box.getBoundingClientRect().top - above;
        box.scrollTop += off;
        return Math.abs(off);
      },
      [text, above],
    );
  const line = page.locator(".ProseMirror > *", { hasText: caret }).first();
  for (let i = 0; i < 20; i++) {
    const off = await place();
    if (off === null) throw new Error(`no line of the script reads "${text}"`);
    if (i === 0) await line.click();
    await page.waitForTimeout(250);
    if (off < 2 && i > 0) return;
  }
  throw new Error(`the line "${text}" would not hold still`);
}

/** A command in the play's title menu. */
async function titleMenu(page, item) {
  await page.getByRole("button", { name: PLAY, exact: true }).first().click();
  await page.locator('.menu [role^="menuitem"]', { hasText: item }).first().click();
}

const SHOTS = [
  {
    name: "script",
    async run(page) {
      await openPlay(page);
      await titleMenu(page, "Dramatists Guild — Modern");
      await scrollTo(page, "SCENE 3", "Father, this is Mr. Greatham.");
    },
  },
  {
    name: "board",
    async run(page) {
      await openPlay(page);
      await surface(page, "Board");
    },
  },
  {
    name: "export",
    async run(page) {
      await openPlay(page);
      await titleMenu(page, /^Export PDF/);
      await page.waitForSelector(".sheet");
    },
  },
  {
    name: "formats",
    async run(page) {
      await openPlay(page);
      // "Edit Current Format…" before 1.1.4: a release out before then runs this script too.
      await titleMenu(page, /^Edit (Script|Current) Format/);
      await page.waitForSelector(".sheet");
    },
  },
  {
    name: "cast",
    async run(page) {
      await openPlay(page);
      await surface(page, "Cast");
      // Who is on stage in each scene, under the company.
      await page.locator(".presence").scrollIntoViewIfNeeded();
      await page.evaluate(() =>
        document.querySelector(".presence").scrollIntoView({ block: "end" }),
      );
    },
  },
  {
    name: "tutorial",
    async run(page) {
      await openPlay(page);
      await page.getByRole("button", { name: "Help & Tutorials" }).click();
      await page.getByRole("button", { name: /^Start: / }).click();
      await page.getByRole("button", { name: "Show Me", exact: true }).waitFor();
    },
  },
  {
    name: "script-dark",
    scheme: "dark",
    async run(page) {
      await openPlay(page);
      await titleMenu(page, "Dramatists Guild — Modern");
      await scrollTo(page, "ACT TWO", "Choose an adverb, and then——");
    },
  },
];

const server = await serve();
const url = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch();
if (!only) rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
let failed = 0;
try {
  for (const [i, shot] of SHOTS.entries()) {
    if (only && !only.includes(shot.name)) continue;
    const context = await browser.newContext({
      viewport: PC ? { width: 1536, height: 864 } : { width: 1440, height: 900 },
      deviceScaleFactor: PC ? 1.25 : 2,
      colorScheme: shot.scheme ?? "light",
    });
    // The page reaches nothing but dist/, as in the app.
    await context.route(
      (u) => u.origin !== new URL(url).origin && !["data:", "blob:"].includes(u.protocol),
      (route) => route.abort(),
    );
    const page = await context.newPage();
    await page.addInitScript((pc) => {
      window.__PROSCENIUM_FIXTURE__ = true;
      if (pc) window.__PROSCENIUM_FIXTURE_PC__ = true;
    }, PC);
    const file = join(OUT, `${String(i + 1).padStart(2, "0")}-${shot.name}.png`);
    try {
      await page.goto(url);
      await shot.run(page);
      await settle(page);
      if (explore)
        console.log(
          shot.name,
          "\n",
          await page.locator(".menu, .sheet, main").first().ariaSnapshot(),
        );
      await page.screenshot({ path: file });
      console.log(`store-screenshots: ${file.slice(ROOT.length + 1)}`);
    } catch (e) {
      failed++;
      console.error(`store-screenshots: "${shot.name}" failed: ${String(e).split("\n")[0]}`);
      await page.screenshot({ path: file.replace(/\.png$/, ".failed.png") }).catch(() => {});
    }
    await context.close();
  }
} finally {
  await browser.close();
  server.close();
}
if (failed) process.exit(1);
