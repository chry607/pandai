"""pandai: the ICAIC practice platform from the command line.

Practise (your solution runs on your own computer):
    pandai login                       save your personal token (website: Command line)
    pandai get [problem]               download a problem into a folder; without a name: list them
    pandai test [file]                 check your solution on the public dev split, offline
    pandai submit [file]               put it on the website with its score
    pandai status                      your latest results

During a contest (your file runs on the judge, under the contest's limits):
    pandai get <problem>
    pandai submit [file]               submit and wait for the verdict
    pandai result <submission-id>      an earlier submission's verdict

Run test and submit inside the problem's folder. Without a file they take solution.py
(or solution.ipynb).

    pandai --update                    get the newest pandai
    pandai --version                   which one this is

Problem setters:
    pandai create task                    make a problem from a table: a few questions, no code
    pandai task data <folder> <table>     put another table into such a problem
    pandai task new <task-id>             for programmers: an example folder for any kind of problem
    pandai task test <folder> [solution]  check the package and grade it locally
    pandai task kit <folder>              what students will get, as a zip (for a blind solve)
    pandai task publish <folder>          check, then upload; graded again on the real judge
    pandai task open <task-id>            let students practise on a published problem
    pandai task pull <task-id>            download a published problem's folder, to edit and republish
    pandai task delete <task-id>          take a problem away; `restore` brings it back within 30 days
    pandai task status <job-id>           result of an earlier publish
"""
import argparse
import getpass
import sys
import uuid
from importlib import metadata

from icaic_cli import coach, create, student
from icaic_cli.client import DEFAULT_API, ApiError, api, load_config, save_config
from icaic_cli.update import update


def login(a):
    cfg = load_config()
    if a.api:
        cfg["api"] = a.api
    if not cfg.get("api"):
        cfg["api"] = input("API address (from the admin): ").strip()
    cfg["token"] = getpass.getpass("Personal token (input hidden): ").strip()
    try:
        me = api(cfg, "GET", "/me")  # the token is checked before it is saved
    except ApiError as e:
        if e.status == 401:
            # Each site has its own database: a token from the dev site is unknown to production.
            raise ApiError(f"{e} at {cfg['api']}. A token works only with the site it was made on; "
                           "for another site, run `pandai login --api <that site's API address>`.") from None
        raise
    save_config(cfg)
    print(f"Logged in as {me['name'] or me['email']} ({me['role']}) at {cfg['api']}")


class Update(argparse.Action):
    """Like --help: does its job and ends, without a command."""

    def __call__(self, parser, *_):
        update()
        parser.exit()


class Version(argparse.Action):
    def __call__(self, parser, *_):
        print("pandai", metadata.version("pandai"))
        parser.exit()


def parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(prog="pandai", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--update", action=Update, nargs=0, help="get the newest pandai, and the contest packages if you have them")
    ap.add_argument("--version", action=Version, nargs=0, help="which pandai this is")
    sub = ap.add_subparsers(dest="cmd", required=True, metavar="command")

    def command(name, fn, help, parent=sub):
        p = parent.add_parser(name, help=help)
        p.set_defaults(fn=fn)
        return p
    target = dict(nargs="?", metavar="file", help="your solution file (default: the one in this problem's folder)")
    contest = dict(type=int, metavar="number", help="only if the problem is in two contests at once")

    p = command("login", login, "save your personal token")
    p.add_argument("--api", help=f"API address (default {DEFAULT_API})")
    p = command("get", student.get, "download a problem, or list them")
    p.add_argument("task_id", nargs="?", metavar="problem")
    p.add_argument("--contest", **contest)
    p.add_argument("--into", help="parent folder (default: the current folder)")
    command("test", student.test, "check a solution on the public dev split, offline").add_argument("target", **target)
    command("evaluate", student.evaluate, "the same as submit, for practice only").add_argument("target", **target)
    p = command("submit", student.submit, "send a solution to the website and wait for its score")
    p.add_argument("target", **target)
    p.add_argument("--contest", **contest)
    p.add_argument("--no-wait", action="store_true", help="don't wait for the verdict")
    command("status", student.status, "your latest results").add_argument("-n", type=int, default=10, help="how many (default 10)")
    command("result", student.result, "an earlier submission's verdict").add_argument(
        "submission_id", type=uuid.UUID, help="as `pandai status` shows it")

    p = command("create", create.create, "make a problem from a table, by answering questions (problem setters)")
    p.add_argument("what", choices=["task"])
    p.add_argument("title", nargs="?", help="the problem's title (default: you are asked)")

    task = sub.add_parser("task", help="write, test and publish problems (problem setters)").add_subparsers(
        dest="sub", required=True, metavar="command")
    command("create", create.create, "the same as `pandai create task`", task).add_argument("title", nargs="?")
    p = command("data", create.data, "put another table into a problem made by `create`", task)
    p.add_argument("folder")
    p.add_argument("table", help="a CSV file with the same columns")
    command("new", coach.new, "for programmers: start from an example folder", task).add_argument("task_id")
    p = command("test", coach.test, "check and grade locally", task)
    p.add_argument("folder")
    p.add_argument("solution", nargs="?", help="a solution file or folder (default: baseline and reference)")
    command("kit", coach.kit, "make the zip students will get", task).add_argument("folder")
    p = command("publish", coach.publish, "upload and publish, also to update a problem", task)
    p.add_argument("folder")
    p.add_argument("--yes", action="store_true", help="don't ask, even if it replaces a problem")
    p.add_argument("--skip-checks", action="store_true", help="don't run the solutions on this computer first")
    command("open", coach.open_task, "let students practise on a published problem", task).add_argument("task_id")
    p = command("pull", coach.pull, "download a published problem to edit it", task)
    p.add_argument("task_id")
    p.add_argument("--version", help="an older version (default: the current one)")
    p.add_argument("--into", help="parent folder (default: the current folder)")
    p = command("delete", coach.delete, "take a published problem away; its results stay", task)
    p.add_argument("task_id")
    p.add_argument("--yes", action="store_true", help="don't ask")
    command("restore", coach.restore, "bring a deleted problem back", task).add_argument("task_id")
    command("status", coach.status, "result of an earlier publish", task).add_argument("job_id")
    return ap


def main():
    try:
        a = parser().parse_args()
        a.fn(a)
    except ApiError as e:
        sys.exit(f"error: {e}")
    except (KeyboardInterrupt, EOFError):
        sys.exit(130)


if __name__ == "__main__":
    main()
