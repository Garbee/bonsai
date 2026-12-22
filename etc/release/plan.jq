# Changes arrive in topological order. A revert of an unshipped change
# removes its original entry before both version selection and rendering.
def active:
  reduce .[] as $c ({};
    if $c.revert != "" and has($c.revert) then
      if .[$c.revert].cancelled then error("Cannot revert a cancellation: " + $c.id)
      elif $c.bump != "" then error("Unreleased revert must omit trailers: " + $c.id)
      else .[$c.revert].cancelled = true | .[$c.id] = {cancelled:true}
      end
    else .[$c.id] = $c end)
  | [.[] | select(.cancelled != true)];

def next_version($bump):
  ($history.previous | if . == "" then "0.0.0" else ltrimstr("v") end
   | split(".") | map(tonumber)) as [$major,$minor,$patch]
  | if $graduate then
      if $major > 0 then error("Already at or above 1.0.0") else [1,0,0] end
    elif $bump == "Major" and $major > 0 then [$major+1,0,0]
    elif $bump == "Major" or $bump == "Minor" then [$major,$minor+1,0]
    elif $bump == "Patch" then [$major,$minor,$patch+1]
    else null end
  | if . then join(".") else null end;

active as $active
| [$active[] | select(.bump != "")] as $changes
| ($changes | max_by(.bump as $b | ["Patch","Minor","Major"] | index($b)) | .bump) as $bump
| next_version($bump) as $version
| {head:$head, previous:$history.previous, base:$history.base, bump:$bump,
   version:$version, changes:$changes,
   review: [$active[] |
     if .revert != "" and .bump == "" then
       {id,reason:"Confirm that this revert of a shipped change is internal."}
     elif .inferred then
       {id,reason:"Check runtime upgrades for breaking changes before accepting Patch."}
     else empty end],
   notes: ([$changes[].notes[]] +
           (if any($changes[]; .inferred) then ["Update runtime dependencies."] else [] end))}
