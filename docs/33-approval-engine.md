# 33 — Approval Engine

Phase 06 · Steps 10, 12
**Single, sequential, parallel and quorum approval. Plus the comment system.**

---

## PART A — APPROVAL ENGINE

### 1. What Phase 04 left unfinished

Phase 04 delivered `approval_matrix` (who may approve what, at which amount) and
`approval_requests` (one pending decision). That covers single-step approval.

The documentation needs more:

- **Credit** escalates by loan amount through four levels (Phase 5 §13)
- **Legal and Technical** run in parallel (Phase 14)
- **Payouts** need maker–checker (Phase 10)

`approval_steps` and `approval_decisions` add the machinery for all of it, so no
module implements its own approval logic.

### 2. Four modes

| Mode | Behaviour |
|---|---|
| `single` | One approver ends it |
| `sequential` | Level 1 must approve before Level 2 is asked |
| `parallel` | Every step asked at once; all must approve |
| `quorum` | N of M approvals suffice (`min_approvals` per step) |

### 3. The ladder is built from the matrix

`request_approval()` reads `approval_matrix`, filtered by activity and amount
band, and creates one `approval_steps` row per level.

**This is why the credit thresholds are data.** Changing "up to ₹25L" from
Credit Manager to Credit Executive changes who is asked, with no deployment.

```sql
select request_approval(
  p_activity    => 'credit_decision',
  p_entity_type => 'application',
  p_entity_id   => :app_id,
  p_amount      => 5000000,
  p_mode        => 'sequential'
);
```

### 4. No authority configured = loud failure

If no matrix row matches, `request_approval()` **deletes the request and
raises**:

```
No approval authority configured for activity "credit_decision" at amount 5000000
HINT: Add a row to approval_matrix for this activity and amount band.
```

The alternative — auto-approving because nobody configured an authority — is how
unapproved money leaves a company. Failing loudly is the only safe default.

*Verified: E13.*

### 5. Segregation of duties

`can_decide_step()` returns false when `approval_requests.requested_by` is the
caller. **The requester can never approve their own request**, in any mode, at
any level.

A second guard, `uq_approval_decision_once`, prevents one person approving the
same step twice — which would otherwise let a single user satisfy a quorum
alone.

*Verified: E12.*

### 6. Rejection ends everything immediately

A `rejected` or `returned` decision at **any** level closes the whole request.
Remaining steps are marked and deactivated.

A rejection that leaves later levels pending would let a case limp forward on a
technicality.

### 7. The decision trail

`approval_decisions` records every decision — including ones that did not
finalise the request:

```
who · what (approved/rejected/returned/delegated/abstained) · when
comments · conditions · delegated_from · ip_address
```

`conditions` supports conditional approval ("approved subject to updated ITR"),
which the documentation requires at Credit, Legal and Technical.

### 8. My approval queue

```sql
select * from my_pending_approvals();
```

Returns only steps the caller may actually decide — `can_decide_step()` is
applied inside the function, so the queue is never padded with items the user
cannot action. Overdue items sort first.

---

## PART B — COMMENT SYSTEM

### 9. One table for every entity

`comments` is generic on `(entity_type, entity_id)`. Phase 04's
`ticket_comments` remains until the support module is ported.

Threading via `parent_comment_id` + `thread_root_id`, so a reply chain is one
indexed read.

### 10. Visibility is the whole point

```
internal    staff only
department  the named department only
customer    visible to the customer
partner     visible to the partner
approval    attached to an approval decision; staff only
```

Getting this wrong leaks an internal credit note to a customer. It is therefore
enforced in **two** places:

1. `get_comments()` filters by principal type
2. **RLS on `comments`** independently denies the row

Two layers because a future caller might query the table directly. RLS is the
boundary; the function is the convenience.

External principals additionally **cannot create** an internal comment — the
INSERT policy restricts a customer to `visibility = 'customer'`.

*Verified: E14 — staff saw both comments; the customer saw only theirs, and no
internal note leaked.*

### 11. Mentions and attachments

`comment_mentions` drives the `comment_mention` notification rule, which reads
`mentioned_user_ids` from the event payload as an array.

`comment_attachments` links to `documents`, so a file shared in a comment
inherits the DMS retention, versioning and access log rather than becoming a
second, unmanaged copy.

### 12. Author denormalisation

`author_name` and `author_role` are stored on the comment.

If a user is deleted, "Priya Sharma (credit_manager) wrote…" must still read
correctly. A join would render "(deleted) wrote…", destroying the value of the
thread as a record of who said what.

---

## 13. Posting

```sql
select post_comment(
  p_entity_type  => 'application',
  p_entity_id    => :app_id,
  p_body         => 'Income proof looks inconsistent with the ITR.',
  p_visibility   => 'internal',
  p_comment_type => 'question',
  p_mention_user_ids => array[:credit_manager_user_id]
);
```

Emits `comment.posted`, which notifies the mentioned users through the ordinary
rule mechanism — no bespoke mention plumbing.
