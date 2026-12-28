"""Rule #2: the pull request must carry a filled-in "Adversarial review" section.

Reads the PR body from the PR_BODY environment variable (never interpolated into a shell).
Passes when the section exists and has real text beyond the template placeholders.
This is a reminder that the review was written down, not proof that it was done well.
"""
import os
import re
import sys

body = os.environ.get("PR_BODY", "") or ""
body = re.sub(r"<!--.*?(-->|\Z)", "", body, flags=re.S)  # drop comments, even an unclosed one
body = re.sub(r"^(```|~~~).*?^\1[^\n]*$", "", body, flags=re.S | re.M)  # drop fenced code

heading = re.compile(r"^(#{1,6}\s*|\*\*)\s*Adversarial review\b.*$", re.M | re.I)
next_heading = re.compile(r"^(#{1,6}\s|\*\*[^*\n]+\*\*\s*$)", re.M)

m = heading.search(body)
if not m:
    print('::error::The PR has no "Adversarial review" section (Rule #2). Use the PR template.')
    sys.exit(1)

rest = body[m.end():]
n = next_heading.search(rest)
section = rest[: n.start()] if n else rest

placeholders = {"- reviewed by:", "- findings:", "reviewed by:", "findings:"}
lines = []
for ln in section.splitlines():
    s = ln.strip()
    if not s or s.lower() in placeholders:
        continue
    s = re.sub(r"^[-*]\s*(\[[ xX]\]\s*)?", "", s)  # bullets and checkboxes are not content
    lines.append(s)
words = re.findall(r"[A-Za-z0-9]{2,}", " ".join(lines))
distinct = {w.lower() for w in words}
if len(words) < 8 or len(distinct) < 5:
    print('::error::The "Adversarial review" section is too thin (Rule #2). Say who reviewed, '
          "list the findings and what was done about each.")
    sys.exit(1)

print("Rule #2 check passed: adversarial review section is filled in.")
