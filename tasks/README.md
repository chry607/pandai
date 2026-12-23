# Example problems

| Problem | Shows | Entry |
|---|---|---|
| `tabular-demo` | The smallest complete problem: classification, accuracy | `solution.py`, CPU |
| `jeepney-eta` | Regression, where a lower score is better | `solution.py`, CPU |
| `shapes-demo` | Images, a GPU and a notebook | `solution.ipynb`, T4 |
| `lost-in-the-fog` | An interactive problem, for practice only | `solution.py`, CPU |

What each file is for and how to write your own: [docs/coach.md](../docs/coach.md). To start one, `icaic task new my-problem`; to check one before publishing, `icaic task test tasks/tabular-demo`.

Two things are missing here on purpose: `data/`, which holds the hidden inputs and labels, and `generators/`, whose seeds rebuild them. This repository is public.
