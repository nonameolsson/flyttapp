import { describe, expect, it } from 'vitest';
import { roomsOutsideWish, wishesText } from './wishes-text.ts';

const wishes = { rent_min: 7000, rent_max: 11000, rooms_min: 2, rooms_max: 4, radius_km: 15 };
/** With plain spaces, whatever kind the number format uses. */
const plain = (text: string | null) => text?.replace(/\s/gu, ' ');

describe('wishesText', () => {
	it('says whole thousands once', () => {
		expect(plain(wishesText(wishes))).toBe('7–11 000 kr · 2–4 rum · 15 km');
	});

	it('writes out a lowest rent that is not a whole thousand', () => {
		expect(plain(wishesText({ ...wishes, rent_min: 7500 }))).toMatch(/^7 500–11 000 kr/);
		expect(plain(wishesText({ ...wishes, rent_min: 500 }))).toMatch(/^500–11 000 kr/);
	});

	it('names only the highest rent when there is no lowest', () => {
		expect(plain(wishesText({ ...wishes, rent_min: 0 }))).toMatch(/^högst 11 000 kr/);
	});
});

describe('roomsOutsideWish', () => {
	it('names the rooms only when they are outside the wish', () => {
		expect(plain(roomsOutsideWish(1, wishes))).toBe('1 rum, du söker 2–4');
		expect(roomsOutsideWish(2, wishes)).toBeNull();
		expect(roomsOutsideWish(null, wishes)).toBeNull();
	});
});
