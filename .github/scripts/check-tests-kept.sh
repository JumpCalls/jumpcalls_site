#!/usr/bin/env bash
# Rule #1 (zero regression): fail if a pull request deletes a test file, lowers the number
# of tests, adds skip/only/todo markers, or changes the test/typecheck/lint/build scripts in
# package.json. Andreas can allow a deliberate change by adding the label
# "test-removal-approved" to the pull request.
# This is a tripwire, not proof: it cannot see every weakened test. The adversarial review
# (Rule #2) must still look at test changes.
# Needs BASE_SHA and HEAD_SHA, and a checkout with full history (fetch-depth: 0).
set -euo pipefail

: "${BASE_SHA:?BASE_SHA is not set}"
: "${HEAD_SHA:?HEAD_SHA is not set}"
ALLOWED="${ALLOWED:-false}"

# The base SHA in the event can be stale after a force-push to the base branch.
# actions/checkout with fetch-depth: 0 has every branch, so fall back to origin/<base branch>.
if ! git cat-file -e "${BASE_SHA}^{commit}" 2>/dev/null && [ -n "${GITHUB_BASE_REF:-}" ]; then
  BASE_SHA=$(git rev-parse "origin/$GITHUB_BASE_REF")
fi

# Test files: *.test.* / *.spec.* with a JS/TS extension. Renaming one to anything else
# (for example .disabled) takes its tests out of the count.
file_re='\.(test|spec)\.[cm]?[jt]sx?$'

# A test case: test( / it( / test.each(...)( at a word boundary. Every match counts, not every line.
case_re='(^|[^A-Za-z0-9_.$])(test|it)(\.each[[:space:]]*\([^)]*\))?[[:space:]]*\('
# Weakening markers: .skip/.only/.todo (also chained, e.g. test.skip.each), xit/fit/xdescribe,
# skipIf/runIf/fails, t.skip()/t.todo(), and skip/todo/only options on a test( / it( / describe( call.
weak_re='(^|[^A-Za-z0-9_$])((test|it|describe)\.(skip|only|todo)|[xf](it|test|describe)|t\.(skip|todo)|(test|it|describe)\.(skipIf|runIf|fails))[[:space:]]*[.(]|(^|[^A-Za-z0-9_.$])(test|it|describe)[[:space:]]*\([^,]*,[[:space:]]*\{[^}]*(skip|todo|only)[[:space:]]*:'

base=$(git merge-base "$BASE_SHA" "$HEAD_SHA")

count() { # count <regex> <rev>: matches in test files, ignoring // comment lines and block-comment lines
  local rev="$2" f total=0 n
  while IFS= read -r f; do
    [ -n "$f" ] || continue
    n=$(git show "$rev:$f" | grep -vE '^[[:space:]]*(//|/?\*)' | grep -oE "$1" | wc -l | tr -d ' ' || true)
    total=$((total + ${n:-0}))
  done < <(git ls-tree -r --name-only "$rev" | grep -E "$file_re" | grep -vE '(^|/)node_modules/' || true)
  echo "$total"
}

scripts_of() { # scripts_of <rev>: the test/typecheck/lint/build scripts from package.json
  if ! git cat-file -e "$1:package.json" 2>/dev/null; then echo '{}'; return; fi
  git show "$1:package.json" | python3 -c '
import json, sys
try:
    s = json.load(sys.stdin).get("scripts", {})
except Exception:
    s = {}
print(json.dumps({k: s.get(k) for k in ("test", "typecheck", "lint", "build")}, sort_keys=True))
' || echo '{}'
}

deleted=$(git diff --name-only --diff-filter=D "$base" "$HEAD_SHA" | grep -E "$file_re" || true)
before=$(count "$case_re" "$base")
after=$(count "$case_re" "$HEAD_SHA")
weak_before=$(count "$weak_re" "$base")
weak_after=$(count "$weak_re" "$HEAD_SHA")
scripts_before=$(scripts_of "$base")
scripts_after=$(scripts_of "$HEAD_SHA")

echo "Tests on base: $before, on this PR: $after"
echo "skip/only/todo markers on base: $weak_before, on this PR: $weak_after"

fail=0
if [ -n "$deleted" ]; then
  echo "::error::Test files deleted:"; echo "$deleted"; fail=1
fi
if [ "$after" -lt "$before" ]; then
  echo "::error::Number of tests dropped from $before to $after."; fail=1
fi
if [ "$weak_after" -gt "$weak_before" ]; then
  echo "::error::New skip/only/todo markers added to tests."; fail=1
fi
# Adding a script that did not exist is fine; changing or removing one is not.
if ! python3 - "$scripts_before" "$scripts_after" <<'PY'
import json, sys
b, a = json.loads(sys.argv[1] or "{}"), json.loads(sys.argv[2] or "{}")
changed = [k for k, v in b.items() if v is not None and a.get(k) != v]
if changed:
    print("::error::package.json scripts changed or removed: " + ", ".join(changed))
    sys.exit(1)
PY
then
  fail=1
fi

if [ "$fail" = 1 ]; then
  if [ "$ALLOWED" = "true" ]; then
    echo "::warning::Label test-removal-approved is set, so this is allowed. Andreas must have OK'd it."
    exit 0
  fi
  echo "Rule #1: never delete or weaken a test. If a test fails, fix the code."
  exit 1
fi
echo "Rule #1 check passed."
