# monday-account-sync

A Node.js script that syncs a plain-text Account column into a Connect Boards Account column in Monday.com CRM, for any contact where the linked column is blank.

## The Problem

Monday.com's Connect Boards column (used to formally link a Contact to an Account) can be empty even when a plain-text Account column on the same board has a value. This script reads the text column and writes the correct linked item reference into the Connect Boards column automatically.

## Requirements

- Node.js 18 or higher (uses native `fetch`)
- A Monday.com account with API access
- Write permission on the Contacts board

## Configuration

Open `sync-accounts.js` and update the four constants at the top of the file:

```js
const API_TOKEN = "your_monday_api_token";
const CONTACTS_BOARD_ID = "your_contacts_board_id";
const LEFT_ACCOUNT_COLUMN_ID = "contact_account"; // Connect Boards column (destination)
const RIGHT_ACCOUNT_COLUMN_ID = "text_mm47hqp6"; // Plain text column (source)
```

### Finding your API token

1. Click your profile avatar in Monday.com
2. Go to **Administration → API** (or **Developers**)
3. Copy your **Personal API Token**

### Finding your Board ID

Open your Contacts board — the ID is the number in the URL:

```
https://yourcompany.monday.com/boards/1234567890
```

### Finding column IDs

Run this query in the [Monday API Playground](https://monday.com/developers/v2):

```graphql
{
  boards(ids: YOUR_BOARD_ID) {
    columns {
      id
      title
      type
    }
  }
}
```

Look for the column with `type: board_relation` (Connect Boards) and `type: text` (plain text).

## Usage

```bash
node sync-accounts.js
```

## What It Does

1. Fetches all contacts from the board (paginated, handles large lists)
2. Auto-discovers the linked Accounts board from the Connect Boards column settings
3. Builds a name lookup map from all items on the Accounts board
4. For each contact where the Connect Boards column is blank:
   - Reads the plain-text Account value
   - Matches it to an Account item by name (case-insensitive)
   - Writes the linked item reference into the Connect Boards column
5. Throttles writes at 200ms intervals to stay within Monday's API rate limits
6. Prints a summary on completion

## Output

```
🚀 Monday.com Account Sync

📋 Fetching all contacts...
  Fetched 300 contacts so far...
🔗 Linked Accounts board ID: 9876543210
🏢 Fetching all accounts...
  Found 212 accounts

🔄 Processing 300 contacts...

  ✅ Updated: Stefan Chitu → Adobe
  ✅ Updated: Tyler Georgeson → Adobe
  ⚠️  No account match for "Adobe Inc" (contact: David Kozatch)
  ⏭️  Skipping: already has linked account

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
✅ Updated:               187
⏭️  Already had value:      54
⚠️  No matching account:    41
➖ No text value:           18
❌ Errors:                   0
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
```

## Caveats

- **Name matching is exact (case-insensitive).** If the text column says `"Adobe Inc"` but the Account item is named `"Adobe"`, it won't match and will be logged as a warning.
- The script is **non-destructive** — it only writes to contacts where the Connect Boards column is currently empty. Existing linked values are never overwritten.
- Running the script multiple times is safe.
