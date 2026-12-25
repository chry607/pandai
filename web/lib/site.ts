// Vercel sets VERCEL_ENV to "production" only for the production deployment; the dev branch's
// preview deployments, local `next dev` and the demo are development sites.
export const isProduction = process.env.VERCEL_ENV === "production";

// The branch this site is built from. Its pandai command is the one that matches the site.
const BRANCH = isProduction ? "main" : "dev";
const REPO = "https://github.com/chry607/pandai";

/** The guides are written for the production site. Elsewhere their commands and links need this site's branch. */
export const forThisSite = (guide: string) =>
  guide
    .replaceAll(
      `${REPO}/archive/refs/heads/main.`,
      `${REPO}/archive/refs/heads/${BRANCH}.`,
    )
    .replaceAll(`${REPO}/tree/main/`, `${REPO}/tree/${BRANCH}/`)
    .replace(/^pandai login$/m, LOGIN);

export const INSTALL = `pip install "pandai[contest] @ ${REPO}/archive/refs/heads/${BRANCH}.tar.gz"`;
// pandai talks to the production API unless it is told otherwise.
export const LOGIN = isProduction
  ? "pandai login"
  : `pandai login --api ${process.env.API_URL}`;

/** The first cell of a Colab notebook for one problem. It keeps Colab's own PyTorch: no [contest]. */
export const colabCell = (problem: string) =>
  [
    `!pip install -q "pandai @ ${REPO}/archive/refs/heads/${BRANCH}.tar.gz"`,
    "import pandai",
    isProduction
      ? `pandai.start("${problem}")`
      : `pandai.start("${problem}", api="${process.env.API_URL}")`,
  ].join("\n");
