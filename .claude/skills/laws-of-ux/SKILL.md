---
name: laws-of-ux
description: Laws of UX (lawsofux.com), one checklist per law. Use to audit a UI against the laws, law by law, and before writing or changing UI so it follows them.
---

# Laws of UX

The 30 laws collected at [lawsofux.com](https://lawsofux.com), each a checklist in `laws/` with the same parts: **Apply** (how to build to the law, and how to fix a finding), **Look for** (the evidence of a violation, in the rendered UI and in code), **Severity**, **Not a violation** (the false positives to drop), and **Further reading** (the law's page on lawsofux.com, and the research or standard behind it).

Pick the mode by the request:

- **Audit**: the person asks to check a UI against the Laws of UX. You report findings law by law, each with what is wrong and what is expected. When they ask for screenshots or before and after, the audit goes on to [visual-audit.md](visual-audit.md).
- **Apply**: you are about to write or change UI. You build to the laws, then check your own work.

## Severity

Every finding carries one of three levels:

- **High**: a person fails the task, picks the wrong thing, loses work, or is misled about state.
- **Medium**: a person is slowed, has to think twice, or must remember something the UI could show.
- **Low**: polish. The task succeeds at the same speed, but the UI is less clear or less pleasant than it could be.

Start from the impact, as the law file's Severity section describes it, then weigh how often and how persistently people meet the problem: raise a finding one level when it sits on a frequent path or meets people on every visit, and lower it when it is rare and easy to recover from. When a finding could be two levels, pick the lower and say why it could be higher.

## The laws

Grouped by what they govern. "Check on" names the surfaces each law bears on most.

| Group | Law | Check on |
| --- | --- | --- |
| Targets and timing | [Fitts's Law](laws/fittss-law.md) | buttons, links, icon buttons, menus, touch |
| | [Doherty Threshold](laws/doherty-threshold.md) | loading, saving, any action that waits on the network |
| | [Postel's Law](laws/postels-law.md) | forms, inputs, search, pasted or imported data |
| Choices | [Hick's Law](laws/hicks-law.md) | menus, toolbars, settings, any screen with many actions |
| | [Choice Overload](laws/choice-overload.md) | pickers, plans, filters, catalogues |
| | [Pareto Principle](laws/pareto-principle.md) | navigation, toolbars, what gets the prominent spot |
| | [Occam's Razor](laws/occams-razor.md) | every screen: elements that earn no place |
| | [Tesler's Law](laws/teslers-law.md) | settings, configuration, forms that ask what the system knows |
| Memory and attention | [Cognitive Load](laws/cognitive-load.md) | dense screens, dashboards, long forms |
| | [Working Memory](laws/working-memory.md) | multi-step flows, comparisons, codes to copy |
| | [Miller's Law](laws/millers-law.md) | long lists, long strings, flat menus |
| | [Chunking](laws/chunking.md) | long text, long forms, numbers and ids |
| | [Selective Attention](laws/selective-attention.md) | alerts, banners, status changes, notices |
| | [Serial Position Effect](laws/serial-position-effect.md) | navigation order, list order, the order of a form |
| | [Von Restorff Effect](laws/von-restorff-effect.md) | primary actions, warnings, the one thing that must stand out |
| | [Zeigarnik Effect](laws/zeigarnik-effect.md) | onboarding, drafts, multi-step tasks, unfinished work |
| Grouping (Gestalt) | [Law of Proximity](laws/law-of-proximity.md) | spacing between labels, fields, groups and actions |
| | [Law of Common Region](laws/law-of-common-region.md) | cards, panels, bordered and shaded groups |
| | [Law of Similarity](laws/law-of-similarity.md) | consistent styling of links, buttons, states and tags |
| | [Law of Uniform Connectedness](laws/law-of-uniform-connectedness.md) | steppers, timelines, connected controls |
| | [Law of Prägnanz](laws/law-of-pragnanz.md) | icons, layout shapes, visual noise |
| Expectations | [Jakob's Law](laws/jakobs-law.md) | conventions: placement, icons, shortcuts, controls |
| | [Mental Model](laws/mental-model.md) | labels, metaphors, what an action does to state |
| | [Paradox of the Active User](laws/paradox-of-the-active-user.md) | onboarding, empty states, help |
| | [Aesthetic-Usability Effect](laws/aesthetic-usability-effect.md) | visual polish, and how much to trust praise from tests |
| Experience over time | [Goal-Gradient Effect](laws/goal-gradient-effect.md) | progress indicators, multi-step flows |
| | [Peak-End Rule](laws/peak-end-rule.md) | errors, success states, the last screen of a flow |
| | [Flow](laws/flow.md) | interruptions, modals, keyboard paths for repeat work |
| | [Parkinson's Law](laws/parkinsons-law.md) | time-boxed tasks, long forms, autofill |
| | [Cognitive Bias](laws/cognitive-bias.md) | defaults, framing, consent, dark patterns |

## Where laws overlap

Some laws describe the same mechanism. File a finding once, under the law that owns it, and name the other:

- **Working memory**: Working Memory owns what people must carry between screens; Miller's Law owns how much a list or string asks them to hold; Chunking owns how content is grouped; Cognitive Load owns effort the design adds overall.
- **Choices**: Hick's Law owns time to pick between known actions; Choice Overload owns comparing many unfamiliar options.
- **Progress**: Goal-Gradient owns progress shown while a task runs; Zeigarnik owns resuming a task that was left.
- **Emphasis**: Von Restorff owns what is made to stand out; Selective Attention owns what is missed or ignored.
- **Grouping**: when a border or background and spacing disagree, Common Region owns the finding.

## Audit

1. **Name the target and look at it.** Say what you are auditing: a route, a component, a flow, or a screenshot. Look at the rendered UI when you can: open it in a browser or a screenshot tool, in each theme and at a narrow and a wide viewport. Read the code behind it too (markup, styles, event handlers, loading states), because several laws are only visible there: target sizes, response times, input parsing. Measure in the browser rather than by eye: element boxes for sizes and gaps, computed styles for spacing and wrapping. Open the same data in each view that shows it, since a state shown in one view and missing from another is a finding. When you only have a screenshot, say which laws you could not check from it.
2. **Read every law file.** All 30, in the order of the table. A law whose Check on column misses the target still gets a line in the report.
3. **Collect findings.** For each law, walk its Look for list over the target. A finding needs evidence of harm a person meets: a measurement (a target is 18 by 18 px), a count (14 top-level menu items), a quote of the copy, or a `file:line`. A law's name is not evidence on its own; some laws are well supported and some only in certain conditions, as their files say. Drop anything the law's Not a violation section rules out, and file overlaps as above.
4. **Report** in the format below. The audit is done when every one of the 30 laws appears in the report, either with findings or with "No finding" or "Not applicable" and a reason of a few words.
5. **Visual audit.** When the person asked for pictures, follow [visual-audit.md](visual-audit.md).

When the person asks you to fix findings, fix only the ones they name (all, if they say all), High first, using each law's Apply section, and re-check each fixed law the same way.

### Report format

```markdown
# Laws of UX audit: <target>

Looked at: <routes, viewports, themes, files>. Could not check: <laws and why, if any>.

| # | Severity | Law | Finding |
| - | -------- | --- | ------- |
| 1 | High | Fitts's Law | Close button is tiny and sits next to Delete |
| 2 | Medium | Hick's Law | Seven equal buttons in the toolbar |

## 1. Close button is tiny and sits next to Delete

**High** · [Fitts's Law](https://lawsofux.com/fittss-law/) · `src/toolbar.ts:42`

**What is wrong:** The close button's hit area is 16×16 px, and Delete is 4 px to its left, so a slightly missed click deletes the item.

**Expected:** A close button of at least 24×24 px, with Delete moved to the far side of the toolbar, 16 px or more away.

## 2. ...

## Law by law

- **[Fitts's Law](https://lawsofux.com/fittss-law/)**: finding 1.
- **[Hick's Law](https://lawsofux.com/hicks-law/)**: finding 2.
- **[Parkinson's Law](https://lawsofux.com/parkinsons-law/)**: Not applicable. No timed or long task on this page.
...
```

- Number the findings by severity, High first; the numbers are how the person picks which to apply.
- Title each finding with the problem, in a few words.
- **What is wrong** is the problem a person meets, with its evidence. **Expected** is the result to aim for, concrete enough to check (a size, a place, a wording). One or two sentences each.
- Link each law's name to its page, from the Further reading of its law file; link a standard from there too when the finding rests on it (a WCAG size, a response-time limit).

## Apply

1. **Pick the laws.** From the table, take every law whose Check on column matches what you are building. A form takes Postel's Law, Tesler's Law, Chunking, Proximity and Doherty Threshold at least; a navigation takes Jakob's Law, Hick's Law, Serial Position and Fitts's Law. When unsure, include the law.
2. **Read their Apply sections** before you write the UI, and build to them.
3. **Check your work.** When the UI is written, walk each picked law's Look for list over it, as an Audit of those laws alone. Fix any High or Medium finding before you hand the work back.
4. **Say which laws you applied** in one line when you report the change, and name any law you chose to break and why (for example, a dense table that trades Cognitive Load for comparison).

## Using this with a design system

The laws are general; a project's own design rules are specific. Where a project's design document (a `DESIGN.md`, a design system, a style guide) sets a value, follow it, and report a law violation it causes as a finding against the document, not the page.
