"""icaic: the ICAIC practice platform from the command line.

Practise (your solution runs on your own computer, the judge scores its outputs):
    icaic login                       save your personal token (website: Command line)
    icaic get [problem]               download a problem into a folder; without a name: list them
    icaic test [file]                 check your solution on the public dev split, offline
    icaic evaluate [file]             score it on the hidden inputs
    icaic status                      your latest results

During a contest (your file runs on the judge, under the contest's limits):
    icaic get <problem>
    icaic submit [file]               submit and wait for the verdict
    icaic result <submission-id>      an earlier submission's verdict

Run test, evaluate and submit inside the problem's folder. Without a file they take solution.py
(or solution.ipynb).

Problem setters:
    icaic task new <task-id>             start a task folder from the example
    icaic task test <folder> [solution]  check the package and grade it locally
    icaic task kit <folder>              what students will get, as a zip (for a blind solve)
    icaic task publish <folder>          upload; graded again on the real judge
    icaic task open <task-id>            let students practise on a published problem
    icaic task pull <task-id>            download a published problem's folder, to edit and republish
    icaic task status <job-id>           result of an earlier publish
"""
import argparse
import getpass
import sys
import uuid

from icaic_cli import coach, student
from icaic_cli.client import DEFAULT_API, ApiError, api, load_config, save_config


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
                           "for another site, run `icaic login --api <that site's API address>`.") from None
        raise
    save_config(cfg)
    print(f"Logged in as {me['name'] or me['email']} ({me['role']}) at {cfg['api']}")


def parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(prog="icaic", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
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
    command("evaluate", student.evaluate, "practice: score a solution on the hidden inputs").add_argument("target", **target)
    p = command("submit", student.submit, "contest: submit and wait for the verdict")
    p.add_argument("target", **target)
    p.add_argument("--contest", **contest)
    p.add_argument("--no-wait", action="store_true", help="don't wait for the verdict")
    command("status", student.status, "your latest results").add_argument("-n", type=int, default=10, help="how many (default 10)")
    command("result", student.result, "an earlier submission's verdict").add_argument(
        "submission_id", type=uuid.UUID, help="as `icaic status` shows it")

    task = sub.add_parser("task", help="write, test and publish problems (problem setters)").add_subparsers(
        dest="sub", required=True, metavar="command")
    command("new", coach.new, "start a task folder from the example", task).add_argument("task_id")
    p = command("test", coach.test, "check and grade locally", task)
    p.add_argument("folder")
    p.add_argument("solution", nargs="?", help="a solution file or folder (default: baseline and reference)")
    command("kit", coach.kit, "make the zip students will get", task).add_argument("folder")
    command("publish", coach.publish, "upload and publish", task).add_argument("folder")
    command("open", coach.open_task, "let students practise on a published problem", task).add_argument("task_id")
    p = command("pull", coach.pull, "download a published problem to edit it", task)
    p.add_argument("task_id")
    p.add_argument("--version", help="an older version (default: the current one)")
    p.add_argument("--into", help="parent folder (default: the current folder)")
    command("status", coach.status, "result of an earlier publish", task).add_argument("job_id")
    return ap


def main():
    a = parser().parse_args()
    try:
        a.fn(a)
    except ApiError as e:
        sys.exit(f"error: {e}")
    except KeyboardInterrupt:
        sys.exit(130)


if __name__ == "__main__":
    main()
