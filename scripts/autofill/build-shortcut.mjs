// Builds the iPhone shortcut that fills in application forms (spec 7.20) from
// the two scripts beside this file:
//
//   node scripts/autofill/build-shortcut.mjs https://flyttapp-kappa.vercel.app Flyttapp.unsigned.shortcut
//
// The file must then be signed on a Mac, or no iPhone takes it; see
// docs/ios-shortcut.md.
import { readFile, writeFile } from 'node:fs/promises';

const [origin, out] = process.argv.slice(2);
if (!/^https:\/\/[^/]+$/.test(origin ?? '') || !out) {
	console.error('Usage: build-shortcut.mjs <https://address> <file>');
	process.exit(1);
}
const script = (name) => readFile(new URL(name, import.meta.url), 'utf8');

const KEY = '0E0C5B4B-6D0B-4B53-9D42-6D7E6B1D0A01';
const READ = '0E0C5B4B-6D0B-4B53-9D42-6D7E6B1D0A02';
const ASK = '0E0C5B4B-6D0B-4B53-9D42-6D7E6B1D0A03';
const FILL = '0E0C5B4B-6D0B-4B53-9D42-6D7E6B1D0A04';

/** Text with an earlier action's output in it, at each `\ufffc`. */
function withOutput(string, uuid, name) {
	return {
		WFSerializationType: 'WFTextTokenString',
		Value: {
			string,
			attachmentsByRange: {
				[`{${string.indexOf('\ufffc')}, 1}`]: {
					Type: 'ActionOutput',
					OutputUUID: uuid,
					OutputName: name
				}
			}
		}
	};
}
const plain = (string) => ({
	WFSerializationType: 'WFTextTokenString',
	Value: { string, attachmentsByRange: {} }
});
const dictionary = (key, value) => ({
	WFSerializationType: 'WFDictionaryFieldValue',
	Value: {
		WFDictionaryFieldValueItems: [{ WFItemType: 0, WFKey: plain(key), WFValue: value }]
	}
});
const page = {
	WFSerializationType: 'WFTextTokenAttachment',
	Value: { Type: 'ExtensionInput' }
};
const action = (name, parameters) => ({
	WFWorkflowActionIdentifier: `is.workflow.actions.${name}`,
	WFWorkflowActionParameters: parameters
});

const fill = (await script('fill-form.js')).replace('= __ANSWER__;', '= \ufffc;');
if (fill.split('\ufffc').length !== 2) throw new Error('fill-form.js needs one __ANSWER__');

const shortcut = {
	WFWorkflowMinimumClientVersion: 900,
	WFWorkflowMinimumClientVersionString: '900',
	WFWorkflowClientVersion: '2605.0.5',
	WFWorkflowIcon: { WFWorkflowIconStartColor: 4274264319, WFWorkflowIconGlyphNumber: 59511 },
	WFWorkflowTypes: ['ActionExtension'],
	WFWorkflowInputContentItemClasses: ['WFSafariWebPageContentItem'],
	WFWorkflowOutputContentItemClasses: [],
	WFWorkflowHasShortcutInputVariables: true,
	WFWorkflowHasOutputFallback: false,
	WFQuickActionSurfaces: [],
	// Asked when the shortcut is added: the member's own key.
	WFWorkflowImportQuestions: [
		{
			ActionIndex: 0,
			Category: 'Parameter',
			ParameterKey: 'WFTextActionText',
			DefaultValue: '',
			Text: 'Klistra in din nyckel från Flyttapp. (Paste your key from Flyttapp.)'
		}
	],
	WFWorkflowActions: [
		action('gettext', { UUID: KEY, WFTextActionText: '' }),
		action('runjavascriptonwebpage', {
			UUID: READ,
			WFJavaScript: await script('read-form.js'),
			WFInput: page
		}),
		action('downloadurl', {
			UUID: ASK,
			WFURL: `${origin}/api/autofill`,
			WFHTTPMethod: 'POST',
			ShowHeaders: true,
			WFHTTPHeaders: dictionary('Authorization', withOutput('Bearer \ufffc', KEY, 'Text')),
			WFHTTPBodyType: 'JSON',
			WFJSONValues: dictionary('page', withOutput('\ufffc', READ, 'JavaScript Result'))
		}),
		action('runjavascriptonwebpage', {
			UUID: FILL,
			WFJavaScript: withOutput(fill, ASK, 'Contents of URL'),
			WFInput: page
		}),
		action('showresult', { Text: withOutput('\ufffc', FILL, 'JavaScript Result') })
	]
};

const escape = (text) =>
	text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
function plist(value) {
	if (typeof value === 'string') return `<string>${escape(value)}</string>`;
	if (typeof value === 'boolean') return value ? '<true/>' : '<false/>';
	if (typeof value === 'number') return `<integer>${value}</integer>`;
	if (Array.isArray(value)) return `<array>${value.map(plist).join('')}</array>`;
	const entries = Object.entries(value).map(([key, v]) => `<key>${escape(key)}</key>${plist(v)}`);
	return `<dict>${entries.join('')}</dict>`;
}

await writeFile(
	out,
	`<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">${plist(shortcut)}</plist>\n`
);
console.log(`Wrote ${out}. Sign it on a Mac before anyone installs it.`);
