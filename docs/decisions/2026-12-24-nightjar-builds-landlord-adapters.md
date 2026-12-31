# Nightjar builds landlord adapters, instead of a GitHub Action

Date: 2026-12-24. Status: 🟡 Default. Affects: §5, §7.10.

The issue the app opens for a new landlord is now given to Nightjar at once,
and the GitHub Action that ran Claude on it (decided 2026-12-19) is gone.
Nightjar builds everything else unattended, with the same checks, limits and
review, so adapters no longer need a second setup with its own secret.

Nightjar's agent has no network, on purpose. A script in the repository
therefore reads the landlord's site first, following robots.txt, and the agent
works from the saved files. This also means that text on a landlord's site no
longer reaches an agent that can use the network or write to the repository.

The cost: an issue waits until the Mac at home is awake, and the agent cannot
look at one more page by itself; it hands the issue back and says which page it
needs.

Considered: letting Nightjar's agent reach chosen sites (its own rules forbid
any network, since a page it can reach can also carry data out), and a GitHub
Action that only collects the pages (it would keep a second setup, and some
landlords' sites refuse GitHub's servers).
