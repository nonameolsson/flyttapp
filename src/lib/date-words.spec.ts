import { describe, expect, it } from 'vitest';
import { dateInWords } from './date-words.ts';

// A Wednesday.
const TODAY = '2027-01-06';
const read = (text: string, today = TODAY) => {
	const found = dateInWords(text, today);
	return found && [found.rest, found.day];
};

describe('dateInWords', () => {
	it.each([
		['ring Telia på fredag', 'ring Telia', '2027-01-08'],
		['Ring Telia senast fredag!', 'Ring Telia!', '2027-01-08'],
		['på måndag: hämta nycklar', 'hämta nycklar', '2027-01-11'],
		['boka hiss nästa fredag', 'boka hiss', '2027-01-15'],
		['städa idag', 'städa', '2027-01-06'],
		['städa i morgon', 'städa', '2027-01-07'],
		['Träffa Kim imorgon förmiddag', 'Träffa Kim imorgon förmiddag', '2027-01-07'],
		['handla på lördag och söndag', 'handla på lördag och söndag', '2027-01-09'],
		['imorgon ring Telia', 'imorgon ring Telia', '2027-01-07'],
		['städa i morrn', 'städa', '2027-01-07'],
		['handla ikväll', 'handla', '2027-01-06'],
		['ring senast på fredag', 'ring', '2027-01-08'],
		['ring på fre', 'ring', '2027-01-08'],
		['ring på måndagen', 'ring', '2027-01-11'],
		['ring fredag 5 mars', 'ring', '2027-03-05'],
		['ring mån 1/3', 'ring', '2027-03-01'],
		['ring tisdag nästa vecka', 'ring', '2027-01-12'],
		['ring 5 mars 2028', 'ring', '2028-03-05'],
		['ring 5/3 2028', 'ring', '2028-03-05'],
		['ring 5/3/2027', 'ring', '2027-03-05'],
		['ring 3:dje mars', 'ring', '2027-03-03'],
		['ring 5. mars', 'ring', '2027-03-05'],
		['städa (senast 5 mars)', 'städa', '2027-03-05'],
		['besiktning 5/3 kl 10', 'besiktning 5/3 kl 10', '2027-03-05'],
		['ring om sju dagar', 'ring', '2027-01-13'],
		['ring om 1 månad', 'ring', '2027-02-06'],
		['städa i övermorgon', 'städa', '2027-01-08'],
		['ring hyresvärden om två veckor', 'ring hyresvärden', '2027-01-20'],
		['ring om 3 dagar', 'ring', '2027-01-09'],
		['säg upp gymmet den 5 mars', 'säg upp gymmet', '2027-03-05'],
		['säg upp gymmet före 5:e januari', 'säg upp gymmet', '2028-01-05'],
		['betala depositionen den 15', 'betala depositionen', '2027-01-15'],
		['betala depositionen den 1:a', 'betala depositionen', '2027-02-01'],
		['hämta bil 30/1', 'hämta bil', '2027-01-30'],
		['hämta bil senast 30/1 på macken', 'hämta bil senast 30/1 på macken', '2027-01-30'],
		['hämta bil 2027-02-01', 'hämta bil', '2027-02-01']
	])('reads Swedish: %s', (text, rest, day) => expect(read(text)).toEqual([rest, day]));

	it.each([
		['Call the movers on Friday', 'Call the movers', '2027-01-08'],
		['call them next Monday', 'call them', '2027-01-11'],
		['clean tomorrow', 'clean', '2027-01-07'],
		['pay by 5 March', 'pay', '2027-03-05'],
		['pay before March 5th', 'pay', '2027-03-05'],
		['pay March 5, 2028', 'pay', '2028-03-05'],
		['call on Friday 5 March', 'call', '2027-03-05'],
		['call Friday next week', 'call', '2027-01-15'],
		['call in two weeks', 'call', '2027-01-20'],
		['pay the deposit by the 15th', 'pay the deposit', '2027-01-15']
	])('reads English: %s', (text, rest, day) => expect(read(text)).toEqual([rest, day]));

	it('means the next one when it is that weekday today', () => {
		expect(read('ring på onsdag')).toEqual(['ring', '2027-01-13']);
	});

	it.each([
		'köp 1/2 liter färg',
		'ring Telia',
		'tvätta lördagskläderna',
		'ring 112 33 44',
		'ordna fredagsmys',
		'hämta 3 mars-kartonger',
		'boka den 31 februari',
		'på fredag',
		'köp majs',
		'läs av mätaren den 45',
		'boka in en dag med Sam',
		'call the 2 movers',
		'köp till 1/2 liter färg',
		'may 20 people fit?',
		'Black Friday rea handla',
		'ring torsdag vecka 9',
		'ring fredag 5 mars 2020',
		''
	])('reads no day in: %s', (text) => expect(read(text)).toBeNull());
});
