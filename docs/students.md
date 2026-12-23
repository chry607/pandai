# Practising on PandAI

PandAI works like the ICAIC contest system. You use it in two ways:

- **Practice**, any time: your solution runs on your own computer, and the judge scores what it
  produced on hidden data.
- **Contests**: your file runs on the judge, under the contest's limits.

The website is <https://pandai-alpha.vercel.app>. Sign in with your 9-digit student number and the
password you were given. The first time, you choose a new one.

---

## 1. Set up your computer (once)

You need Python 3.12 or newer. The judge uses 3.13.

```bash
python -m venv icaic-env
source icaic-env/bin/activate            # Windows: icaic-env\Scripts\activate
pip install "icaic[contest] @ https://github.com/chry607/pandai/archive/refs/heads/main.tar.gz"
icaic login
```

`[contest]` installs the judge's exact package versions (PyTorch included, so it is a big download).
Leave it out if you want to keep your own versions; `icaic test` tells you where they differ.

`icaic login` asks for a token. Make one on the website under **Command line**, one for each computer
you use. A token is as good as your password: don't put it in a notebook, a chat or a git repository.
If one gets out, revoke it on the same page.

To update `icaic` later, run the same `pip install` line with `--force-reinstall --no-deps`.

---

## 2. Practise

```bash
icaic get                   # the problems open for practice
icaic get tabular-demo      # one of them, in a folder of the same name
cd tabular-demo
```

The folder holds the statement (`statement.md`, and the same as a notebook), the training data in
`data/public/`, and `solution.py` or `solution.ipynb` to fill in. Then:

```bash
icaic test                  # on the public dev split: offline, as often as you like
icaic evaluate              # on the hidden data: a real score
icaic status                # your latest results
icaic result <id>           # one of them again, with its error; `icaic status` shows the ids
```

Both commands also take another file: `icaic test my-second-try.py`.

**What `icaic evaluate` does.** It downloads the hidden inputs into a private temporary folder, lets
the grader read them, and deletes them before your code starts. Your solution runs on your computer.
Only its outputs are uploaded; the judge has the labels and scores them. The labels never leave it.

- If your solution fails on your computer, nothing is uploaded and the run doesn't count.
- You have **30 scored runs** for each version of a problem. Sending the same outputs twice is refused
  and doesn't use one up.
- You see the score on the **validation** data. The **test** score shows too once a contest with that
  problem is over, or from the start if the problem setter chose that.
- The problem's page shows everyone's best practice score.
- Your own computer isn't the judge. `icaic` doesn't stop you at the time limit in `evaluate`, but it
  prints how long you took and what the limit would have been.

A few problems are **scored only by `icaic test`**: ones where the hidden data would be the answer,
like the maps in "Lost in the Fog".

---

## 3. Contests

A contest's problems appear on its page when it starts. Get them with `icaic get <problem>` or
**Download the kit**, work on them, and submit:

- on the website: open the problem in the contest, choose your file, **Submit**; or
- in the problem's folder: `icaic submit`.

You submit **one file**, `solution.py` or `solution.ipynb`, up to 10 MB. It trains and predicts on the
judge within the time limit. There is **no internet** there, so nothing can be downloaded while it runs.

| The judge | |
|---|---|
| CPU problems | up to 4 cores and 32 GB of memory |
| GPU problems | one T4 with 16 GB. It has **no bf16**: use fp16 |
| Packages | Python 3.13 with the versions in [`env/requirements-contest.txt`](../env/requirements-contest.txt) |

**How a submission is scored.** One run covers three hidden parts of the data:

1. **Prevalidation**, a small part, scored first. If your solution fails, this is where you see the error
   message and the traceback.
2. **Validation**. You see the score, and the leaderboard uses it during the contest. The time and memory
   you see are rounded up, to 10 s and 256 MB.
3. **Test**. You see nothing until the contest is over. It decides the final ranking.

**Points.** For each problem the baseline is worth 0 points. 100 points is the setter's reference
solution (slightly less than its full score), or the best submission if somebody beats that. Equal
totals are ranked by time: from the start to the submission that scored, added up over the problems.

**Submissions are limited** for each problem, usually to 10 on a CPU problem and 6 on a GPU problem; the
contest page shows how many you have left. A run that fails costs one. A file you already sent is refused
and costs nothing. If the judge itself fails, the submission doesn't count. Two of yours can be graded
at the same time. A submission can't be taken back.

**Pick your finals.** Tick up to **two** submissions for each problem before the end; the better one on
the test data counts. Where you pick fewer, your best ones on validation fill the places.

**The freeze.** Near the end the leaderboard may stop moving. You still see your own scores.

**Questions.** Ask about a problem in the contest's **Questions** tab. Answers for everyone and
announcements appear there too.

**Teams.** In a team contest three people compete as one: the submissions, the limit and the finals are
shared, and anyone on the team can submit.

When a contest ends and the last submissions are graded, the final ranking appears and its problems open
for practice.

### Replays

Missed a contest, or want another go? Open it and press **Start a replay**. You get the same length of
time on your own clock. Practise its problems as usual: the `icaic evaluate` runs you send in that time
are ranked among the final standings. Only you see your row, and the official results don't change.

---

## 4. Reading a verdict

| On the website | `icaic` | What it means |
|---|---|---|
| OK | `OK` | It ran and was scored |
| Wrong output format | `PE` | A function is missing, or what it returned has the wrong shape, type or values |
| Runtime error | `RE` | Your code raised an error |
| Out of time | `TLE` | Training and predicting together took longer than the limit |
| Out of memory | `MLE` | It needed more memory than the judge has |
| Judge failed | `Crash` | Our fault, not yours. It doesn't count; submit again |

**In a notebook**, the code cells run from top to bottom in one go. Lines that start with `%` or `!` are
skipped, so `!pip install` does nothing on the judge. Everything at the top level counts towards the time.

---

## 5. No GPU? Use Kaggle or Colab

Both have a free T4, the judge's GPU, and Python 3.13. Use your own account and keep the notebook
**private**.

1. **Token.** Add your token as a secret named `ICAIC_TOKEN` (Kaggle: Add-ons › Secrets; Colab: the key
   icon on the left).
2. **GPU.** Choose a T4. On Kaggle also turn the internet on.
3. **First cell:**

```python
PROBLEM = "shapes-demo"                  # its name in `icaic get`
import os

try:                                     # Kaggle
    from kaggle_secrets import UserSecretsClient
    os.environ["ICAIC_TOKEN"] = UserSecretsClient().get_secret("ICAIC_TOKEN")
except ImportError:                      # Colab
    from google.colab import userdata
    os.environ["ICAIC_TOKEN"] = userdata.get("ICAIC_TOKEN")
os.environ["CUDA_VISIBLE_DEVICES"] = "0"  # Kaggle gives you two T4s, the judge has one

!pip install -q "icaic[contest] @ https://github.com/chry607/pandai/archive/refs/heads/main.tar.gz"
!icaic get {PROBLEM}
%cd {PROBLEM}
```

4. **Your solution.** Bring the file in (upload it, or clone your own private repository) and name it:

```python
!icaic test /path/to/solution.ipynb
!icaic evaluate /path/to/solution.ipynb
```

If PyTorch doesn't find the GPU after the install, restart the session and install `icaic` without
`[contest]`: that keeps the notebook's own PyTorch.

A T4 on Kaggle or Colab is a good guide to your time on the judge. A laptop isn't.

---

## 6. When something goes wrong

| You see | Do this |
|---|---|
| `invalid or revoked token` | Make a new token under **Command line**, then `icaic login` |
| `this is not a problem folder` | `cd` into the folder that `icaic get` made |
| `A newer version of this problem is out` | `icaic get <problem>` in the folder above. Your solution stays as it is |
| `warning: numpy … here, the grader uses …` | Install `icaic[contest]`, or accept that scores may differ a little |
| `the judge is not reachable right now` | Try again in a minute |
| The first command takes a minute | The server sleeps when nobody uses it. That is normal |
| Your contest submission says **Waiting** | The judge is busy or grading is paused. It starts by itself |

On Windows, `icaic` can't measure your solution's memory. The judge does.

---

## 7. Fair play

Practice runs on trust: your computer holds the hidden inputs for a moment, and the judge sees only
outputs. Keeping the inputs or editing the outputs would only fool you. In a contest, work alone or with
your team, and share solutions only after it ends.
