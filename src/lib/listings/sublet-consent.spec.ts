import { describe, expect, it } from 'vitest';
import { statedConsent } from './sublet-consent.ts';

describe('statedConsent', () => {
	it.each([
		'Uthyrningen är godkänd av föreningen.',
		'Hyresvärden har godkänt.',
		'Godkänt av hyresvärden!',
		'Styrelsen har redan gett sitt samtycke.',
		'Uthyres med föreningens godkännande.',
		'Andrahandsuthyrningen är godkänd.',
		'Tillstånd beviljat av hyresnämnden.',
		'Subletting is approved by the housing association.',
		'The landlord has approved.'
	])('reads "%s"', (sentence) => {
		expect(statedConsent(`Fin tvåa. ${sentence} Hör av dig!`)).toBe(sentence);
	});

	it.each([
		'Kräver godkännande.',
		'Uthyrningen kräver godkännande av föreningen.',
		'Hyresgästen ska godkännas av föreningen.',
		'Du måste bli godkänd av styrelsen.',
		'Inte godkänd av föreningen än.',
		'Uthyres förutsatt att föreningen har godkänt.',
		'Vi väntar på att bli godkända av föreningen.',
		'Husdjur är godkänt av hyresvärden.',
		'Är det godkänt av hyresvärden?',
		'Subject to being approved by the board.',
		'Nyrenoverat kök, godkänt av alla.'
	])('does not read "%s" as given', (sentence) => {
		expect(statedConsent(sentence)).toBeNull();
	});

	it.each([
		'Föreningen har godkänt inglasningen av balkongen.',
		'Styrelsen har godkänt vår nya altan.',
		'Med hyresvärdens tillstånd får man grilla på balkongen.',
		'The landlord has approved the new kitchen.',
		'Godkänt av föreningen 2024 till och med juni.'
	])('does not take "%s" for consent to sublet', (sentence) => {
		expect(statedConsent(sentence)).toBeNull();
	});

	it('quotes a line without its list mark', () => {
		expect(statedConsent('Bra att veta\n- Godkänd av BRF\n- Balkong')).toBe('Godkänd av BRF');
	});

	it('finds nothing in no text', () => {
		expect(statedConsent(null)).toBeNull();
	});
});
