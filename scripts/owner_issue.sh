#!/usr/bin/env bash
# Keeps one GitHub issue open while owner requests wait, so that GitHub emails the maintainer.
# The issue is public. It shows the number of requests and nothing else.
#
#   scripts/owner_issue.sh <number waiting>        (needs the gh command and GH_TOKEN)
set -euo pipefail

waiting=${1:?Give the number of waiting requests}
[[ $waiting =~ ^[0-9]+$ ]] || { echo "Not a number: $waiting" >&2; exit 2; }
label=owner-requests
title="Owner requests waiting: $waiting"

open=$(gh issue list --state open --label "$label" --limit 1 --json number,title --jq '.[] | "\(.number) \(.title)"')
number=${open%% *}
before=${open##* }

if [[ -z $open ]]; then
  [[ $waiting -eq 0 ]] && exit 0
  gh label create "$label" --force --description "Requests from venue owners are waiting" > /dev/null
  gh issue create --label "$label" --title "$title" \
    --body 'Someone who runs a place on the map has asked for a change. To see and decide it, run `node scripts/owner_requests.ts list`.'
elif [[ $waiting -eq 0 ]]; then
  gh issue close "$number" --comment "All requests are handled."
elif [[ $waiting -ne $before ]]; then
  gh issue edit "$number" --title "$title"
  # Only a comment sends an email, so write one when there is something new.
  if [[ $waiting -gt $before ]]; then gh issue comment "$number" --body "Now $waiting waiting."; fi
fi
