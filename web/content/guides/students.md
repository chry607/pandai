PandAI works like the ICAIC contest system. You use it in two ways:

- **Practice**, any time: your solution runs on your own computer, and the website gets the file and its score.
- **Contests**: your file runs on the judge, under the contest's limits.

What you can be asked to do is in [What a contest asks for](/syllabus/contest), and each topic of the syllabus has its own page [here](/syllabus).

## Set up your computer
You do this once. You need Python 3.13, the judge's version. 3.12 works too; newer ones don't, because some of the contest's packages can't be installed there yet.

```bash
python3.13 -m venv pandai-env             # Windows: py -3.13 -m venv pandai-env
source pandai-env/bin/activate            # Windows: pandai-env\Scripts\activate
pip install "pandai[contest] @ https://github.com/chry607/pandai/archive/refs/heads/main.tar.gz"
pandai login
```

With uv, make the environment with `uv venv --python 3.13 pandai-env` and type `uv pip install` instead of `pip install`.

`[contest]` installs the contest's packages in the judge's exact versions, PyTorch included: about 0.5 GB to download on a Mac or Windows, 3.6 GB on Linux. Leave it out to keep your own versions; `pandai test` and `pandai submit` tell you where they differ.

`pandai login` asks for a token. Make one under [Command line](/tokens), one for each computer you use. A token is as good as your password: don't put it in a notebook, a chat or a git repository. If one gets out, revoke it on the same page.

**To update later**, type `pandai --update`. It gets the newest `pandai`, and the contest's packages if you have them all in the judge's versions; if not, it leaves your own alone. On Windows it prints the command for you to run.

**The packages a solution can use** are Python's standard library and [ICAIC's official list](/docs). `pandai test` and `pandai submit` don't see anything else you have installed, so a solution that imports it fails, as it would in a contest.

## Practise
```bash
pandai get                   # the problems open for practice
pandai get tabular-demo      # one of them, in a folder of the same name
cd tabular-demo
```

The folder holds the statement (`statement.md`, and the same as a notebook), the training data in `data/public/`, and `solution.py` or `solution.ipynb` to fill in. Then:

```bash
pandai test                  # on the public dev split: offline, as often as you like
pandai submit                # puts your file on the website, with its score
pandai status                # your latest results
pandai result <id>           # one of them again; `pandai status` shows the ids
```

`pandai test` and `pandai submit` also take another file: `pandai submit my-second-try.py`.

**What `pandai submit` does in practice.** It downloads the hidden inputs into a private temporary folder, lets the grader read them, and deletes them before your code starts. Your solution runs on your computer. Then its outputs and your file are uploaded, and the judge, which has the labels, scores them. The labels never leave it.

- If your solution fails on your computer, nothing is uploaded and the run doesn't count.
- There is **no submission limit** in practice, before a mock or after it. Only mocks have one. Sending the same outputs twice is refused.
- You see the score on the **validation** data. The **test** score shows too once a contest with that problem is over, or from the start if the problem setter chose that.
- Only you and the problem setters can open or download your file. Everybody sees your best score on the problem's page.
- **The judge's limits hold in practice too**, for `pandai test` and `pandai submit`. A run that goes past the problem's time limit is stopped (`TLE`), and so is one that uses more than 32 GB of memory, or all the memory your computer has if that is less (`MLE`). A computer with fewer cores than the judge's 4 gets more time, in the same measure. Your computer isn't the judge, though: a GPU problem can run out of time on a laptop and be fine on a T4.

**Interactive problems**, such as "Lost in the Fog", are different in practice. Their hidden data would be the answer, so nobody gets it: `pandai submit` plays the public games and sends your file with the score your computer worked out. The website says so beside the score, and there is no ranking.

## Study
- **Topics and difficulty.** [Problems](/problems) can be filtered by topic, by difficulty, and by what you haven't cleared. On a problem's page the topics are covered, because they are a hint; press to see them.
- **Cleared** means that a validation score of yours reached 100 points: 90% of the way from the baseline to the setter's reference solution.
- **Save** a problem for later, and write **notes** on it. Only you see them.
- **[Study plans](/plans)** are lists of problems in a good order, put together by the setters. A plan ticks off what you have cleared.
- **The pages on the syllabus** say what each topic is, with a short example that runs with the contest's packages, and name the problems to practise it on.
- Under a problem you find its **editorial**, when there is one, and other people's **solutions** and questions.

## Contests
**Before.** Register on the contest's page, so the others see that you are in. Your first submission registers you too. **Add it to your calendar** does what it says, with a reminder a quarter of an hour before.

**During.** The problems appear on the contest's page when it starts. Each problem shows the two commands to copy: `pandai get <problem>` brings its folder to your computer, `pandai submit` sends your solution. You can submit in two ways:

- in the terminal, inside the problem's folder: `pandai submit`; or
- on the website: open the problem in the contest, choose your file, **Submit**.

The result appears on the page by itself. The contest's **Submissions** tab lists what you sent, one problem at a time.

You submit **one file**, `solution.py` or `solution.ipynb`, up to 10 MB. It trains and predicts on the judge within the time limit. There is **no internet** there, so nothing can be downloaded while it runs.

| The judge | |
|---|---|
| CPU problems | up to 4 cores and 32 GB of memory |
| GPU problems | one T4 with 16 GB. It has **no bf16**: use fp16 |
| Packages | Python 3.13 with [ICAIC's official list](/docs), nothing else |

**How a submission is scored.** One run covers three hidden parts of the data:

1. **Prevalidation**, a small part, scored first. If your solution fails, this is where you see the error message and the traceback.
2. **Validation**. You see the score, and the leaderboards use it during the contest. The time and memory you see are rounded up, to 10 s and 256 MB.
3. **Test**. You see nothing until the contest is over. It decides the final result.

**Leaderboards.** Each problem has its own: place, name and score, the best score first. Between equal scores the one sent earlier ranks higher. During a contest they show validation scores; when it is over, and in practice after it, they show scores on the hidden test data.

**Points** turn the scores of different problems into one scale, for the ratings and the bars beside your scores. For each problem the baseline is worth 0 points. 100 points is the setter's reference solution (slightly less than its full score), or the best submission if somebody beats that. Equal totals are ranked by time: from the start to the submission that scored, added up over the problems.

**Submissions are limited** for each problem, usually to 10 on a CPU problem and 6 on a GPU problem; the contest page shows how many you have left. A run that fails costs one. A file you already sent is refused and costs nothing. If the judge itself fails, the submission doesn't count. Two of yours can be graded at the same time. A submission can't be taken back.

**Pick your finals.** Tick up to **two** submissions for each problem before the end; the better one on the test data counts. Where you pick fewer, your best ones on validation fill the places.

**The freeze.** Near the end the leaderboards may stop moving. You still see your own scores.

**Questions.** Ask about a problem in the contest's **Questions** tab. Answers for everyone and announcements appear there too, and an announcement also pops up on whatever page you have open. The forum is read-only while a contest runs.

**Teams.** In a team contest three people compete as one: the submissions, the limit and the finals are shared, and anyone on the team can submit.

When a contest ends, a message says so on whatever page you have open. Once the last submissions are graded, the leaderboards show the final scores and its problems open for practice.

## The leaderboard and ratings
| Shown as | Meaning |
|---|---|
| a number | Official: a place, and in a rated contest a new rating |
| `*` | Out of competition: scored like everybody and shown with the place it would have had, in brackets. Nobody else's place changes. Problem setters always are; you can choose it until your first submission |
| `#` | A virtual mock, after the contest. Only you see yours |

Choose the problem above the table, and whether you see everyone, only who is official, or your friends.

**Ratings** follow the formula Codeforces uses. Everybody starts at 1500. After a rated contest, finishing higher than your rating predicts raises it, finishing lower takes some away, and the changes add up to zero. Team contests and practice are never rated.

| Rating | Title |
|---|---|
| under 1300 | Dawn |
| from 1300 | Sunrise |
| from 1450 | Morning |
| from 1600 | Noon |
| from 1800 | Zenith |

**Virtual mocks.** Missed a contest, or want another go? Open it under [Contests](/contests) and press **Start a virtual mock**. You get the same length of time and the same submission limits, on your own clock. Send your solutions with `pandai submit`: they run on your computer, never on the judge, and your best two on validation become your finals. You are ranked among the final standings, where only you see it, and the official results don't change. Once a problem's limit is used up you can still submit, but that is practice and doesn't count in the virtual mock. Interactive problems can't be ranked in one.

## Your account, friends and the forum
- **[Your account](/account):** a handle (the name everybody sees instead of your real one), a picture, a few words about you, the colours of the website, less motion, and which notifications you want.
- **Your profile** shows your rating over time, your contests, the problems you have cleared and the days you practised. Everybody here can see it. Your student number shows only to you and the problem setters.
- **Friends:** press the star beside a name. The leaderboard and the [ranking](/ranking) can show only your friends. Nobody is told.
- **[Forum](/forum):** questions, news, editorials and solutions, in Markdown with code and formulas. `@handle` tells somebody that you mean them. Share a solution only once its contest is over.

## Reading a verdict
| On the website | `pandai` | What it means |
|---|---|---|
| OK | `OK` | It ran and was scored |
| Wrong output format | `PE` | A function is missing, what it returned has the wrong shape, type or values, or your code imports something that isn't a contest package |
| Runtime error | `RE` | Your code raised an error |
| Out of time | `TLE` | Training and predicting together took longer than the limit |
| Out of memory | `MLE` | It needed more memory than the judge has |
| Judge failed | `Crash` | Our fault, not yours. It doesn't count; submit again |

**In a notebook**, the code cells run from top to bottom in one go. Lines that start with `%` or `!` are skipped, so `!pip install` does nothing on the judge. Everything at the top level counts towards the time.

## No fast computer? Use Colab or Kaggle
Both are free and have a T4, the judge's GPU. On every problem's page, **No fast computer? Use Google Colab** shows the cell to copy. It looks like this:

```python
!pip install -q "pandai @ https://github.com/chry607/pandai/archive/refs/heads/main.tar.gz"
import pandai
pandai.start("shapes-demo")      # the problem's name in `pandai get`
```

1. Open a [new notebook](https://colab.research.google.com/#create=true). For a GPU problem choose **Runtime › Change runtime type › T4 GPU** first. (Kaggle: choose a T4 and turn the internet on.)
2. Paste the cell and run it. It asks for your token, gets the problem, shows the statement with its pictures, and adds a cell that holds the starter file.
3. Write your solution in that cell. Its first line, `%%solution`, saves it as your solution file each time you run it.
4. Run `!pandai test`, then `!pandai submit`, each in a cell of its own.

`pandai.data()` gives you exactly what the judge hands to your functions, to look at in a cell. To be asked for the token only once, save it as a secret named `PANDAI_TOKEN` (Colab: the key icon on the left; Kaggle: Add-ons › Secrets). Keep the notebook **private**.

**Is it fair?** In a contest every solution runs on the judge, so your computer makes no difference to the result. In practice and in virtual mocks it runs where you are, so a computer with fewer processor cores than the judge's 4 gets a longer time limit: with 2 cores twice as long, with 1 core four times. `pandai` tells you when it does that. Memory can't be made up for: a run stops at what the computer has.

Colab brings its own versions of the packages, so `pandai` warns that scores may differ a little. If a package is missing, install it in a cell, for example `%pip install catboost`. A notebook that is closed loses its files: what you submitted is on the website.

## When something goes wrong
| You see | Do this |
|---|---|
| `command not found: pandai`, but `icaic` works | The command used to be called `icaic`. In the same environment, type `pip uninstall icaic` first, then the install command again (with uv, `uv pip` instead of `pip`). Your saved token stays |
| `invalid or revoked token` | Make a new token under [Command line](/tokens), then `pandai login` |
| `this is not a problem folder` | `cd` into the folder that `pandai get` made |
| `A newer version of this problem is out` | `pandai get <problem>` in the folder above. Your solution stays as it is |
| `warning: the judge has other versions …` | Update the packages, or accept that scores may differ a little |
| `import failed: No module named …` | It isn't a [contest package](/docs). If it is one, install `pandai[contest]` |
| On a Mac, in your own notebook: `Library not loaded: @rpath/libomp.dylib` | `brew install libomp`: LightGBM and XGBoost need it |
| On a Mac, your own notebook dies or hangs with PyTorch and LightGBM or XGBoost in it | They clash there. `pandai test`, `pandai submit` and the judge run the same file without trouble |
| `the judge is not reachable right now` | Try again in a minute |
| The first command takes a minute | The server sleeps when nobody uses it. That is normal |
| Your contest submission says **Waiting** | The judge is busy or grading is paused. It starts by itself |

On Windows, `pandai` keeps the time limit but can't measure your solution's memory. The judge does.

## Fair play
Practice runs on trust: your computer holds the hidden inputs for a moment, and the judge sees only outputs. Keeping the inputs or editing the outputs would only fool you. In a contest, work alone or with your team, and share solutions only after it ends.
