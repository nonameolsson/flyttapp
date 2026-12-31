---
name: plain-language
description: Write or rewrite text in plain language (ISO 24495-1:2023). Use when writing or editing text people will read, such as UI strings, notifications, the changelog, docs, issues, pull request descriptions and reports, or when the user asks for plain, clear or simpler writing.
argument-hint: '[text or files to rewrite]'
---

Write in plain language (ISO 24495-1:2023): main point first, short sentences,
familiar words, a structure where things are easy to find, and technical
choices explained.

What to rewrite, if said: $ARGUMENTS. Otherwise apply this to what you are
writing now.

The standard has four principles. Check the text against each.

## 1. Relevant: readers get what they need

- Know who reads it and what they will do next.
- Keep what helps them do that. Cut the rest.

## 2. Findable: they can find it

- Put the main point, decision or action first.
- Use headings that say what is under them.
- One topic per paragraph. Use a list for steps or parallel items, a table to
  compare.

## 3. Understandable: they understand it

- Short sentences, one idea each. Aim for under 20 words.
- Familiar words. Keep one word for one thing all the way through.
- Active voice that names who does what.
- Explain a term or abbreviation the first time, or leave it out.
- For a technical choice, say what was chosen, why, and what it costs.

## 4. Usable: they can act on it

- Say what to do, by when, and what happens then.
- Read it as the reader: can they act without asking a question?

## When rewriting

- Keep the facts, numbers, conditions and warnings. Plain is not vaguer.
- Leave code, commands, quotes and legal wording as they are.
- Keep the language of the text. In this repository the UI is Swedish and
  English (`messages/sv.json`, `messages/en.json`): change both.
