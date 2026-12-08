// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The format sampler: the play the designer lays out when it is not
 * previewing the writer's own (docs/app/formatting/formats-and-layout.md#SET-D104,
 * docs/app/formatting/formats-and-layout.md#FMT-205).
 *
 * It exists to be moved by a format, so it holds one of everything a format
 * decides: a title page for {title}, {author} and {draftDate}, two acts and
 * their scenes for {act}, {scene} and act-scene-page numbers, a scene
 * heading, stage directions, cues with and without an extension, a
 * parenthetical, a transition, a lyric, centred text and dual dialogue.
 * designer.test.ts holds it to all of that.
 *
 * It used to end on a speech longer than any page, written to split under
 * every format. Coward wrote none that long, so where one of his speeches
 * crosses a page depends on the format: under the house format, the poem Sorel
 * reads carries over onto page 2, under her (CONT'D). A writer who needs to
 * see a split in another format turns on Preview with This Play.
 *
 * Every word is Noël Coward's, from Hay Fever (first edition, Ernest Benn,
 * 1925), public domain in the United States: the app's sample play and its
 * tutorials are the same play (src/workspace/sample-play.ts). Four passages,
 * each in his order: the opening of Act One, where Sorel reads a poem aloud;
 * the silent tea that ends it; the adverb game in Act Two; and the scene that
 * ends Act Two. His acts have no scenes, so the passages are numbered,
 * SCENE 1 and SCENE 2, and never titled. Layout only besides: the scene
 * heading puts his setting ("the hall of the BLISSES' house at Cookham") beside
 * Act One's time; straight quotes; bracketed directions as parentheticals, or
 * as directions of their own after a speech; his underlined words in
 * italics; the poem's lines, which his text runs together between dashes, as
 * a lyric; Sorel's (off) as a cue extension; the speeches spoken at once as
 * dual dialogue, two at a time; and his act curtains as a transition and as
 * centred text. The title page's contact is the publisher his first edition
 * sends applications for performing rights to.
 */
import { parse } from "../../fountain";
import type { Doc, FrontMatter } from "../../fountain/model";
import type { LayoutMeta } from "../../layout";

/** The sampler as Fountain — kept readable, since the writer reads it in the preview. */
export const FORMAT_SAMPLER = `Title: Hay Fever
Credit: a light comedy in three acts by
Author: Noël Coward
Source: Passages from the first edition (1925)
Draft date: June 1925
Contact:
    Ernest Benn Limited
    8 Bouverie Street, E.C. 4
    London

# ACT ONE

## SCENE 1

.THE HALL OF THE BLISSES' HOUSE AT COOKHAM. SATURDAY AFTERNOON.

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

## SCENE 2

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

JUDITH
"Saucily." I've got a lovely idea for "saucily."

MYRA
(at SIMON)
I should think "rudely" would be the easiest.

SIMON
Don't be sour, Myra.

JUDITH
The great thing is to get an obscure word.

SIMON
What a pity Irene isn't here—she knows masses of obscure words.

MYRA
She's probably picked them up from her obscure friends.

SIMON
It's no use being catty about Irene; she's a perfect darling.

MYRA
I wasn't being catty at all.

SIMON
Yes, you were.

SOREL (OFF)
Hurry up!

JUDITH
Quickly, now! We must think——

JACKIE
(helpfully)
"Appendicitis."

JUDITH
(witheringly)
That's not an adverb.

SIMON
You're thinking of Charades.

SANDY
Charades are damned good fun.

SIMON
Yes, but we don't happen to be doing them at the moment.

SANDY
Sorry.

JUDITH
"Saucily."

SIMON
No, "winsomely's" better.

JUDITH
All right. Call her in.

SIMON
(calling)
Sorel—come on; we're ready.

Re-enter SOREL.

SANDY
(hoarsely to SIMON)
Which is it?—"saucily" or "winsomely"?

SIMON
(whispering)
"Winsomely."

## SCENE 2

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

> CURTAIN. <
`;

let parsed: { doc: Doc; frontMatter: FrontMatter } | null = null;

/** The sampler, parsed once: its document and its title page. */
export function formatSampler(): { doc: Doc; frontMatter: FrontMatter; meta: LayoutMeta } {
  parsed ??= parse(FORMAT_SAMPLER);
  const { doc, frontMatter } = parsed;
  return {
    doc,
    frontMatter,
    meta: { title: frontMatter.title, author: frontMatter.authors?.join(", "), frontMatter },
  };
}
