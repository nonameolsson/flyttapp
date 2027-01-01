/**
 * Says that a home being added is kept when its form is left (spec 5): Cancel
 * takes nothing away, and the member is not to wonder.
 */
let shown = $state(false);

export const draftKept = {
	get shown() {
		return shown;
	},
	say: () => {
		shown = true;
	},
	close: () => {
		shown = false;
	}
};
