const API_TOKEN = "";
const CONTACTS_BOARD_ID = "";
const LEFT_ACCOUNT_COLUMN_ID = ""; // Connect Boards column
const RIGHT_ACCOUNT_COLUMN_ID = ""; // Plain text column (better data)

const API_URL = "https://api.monday.com/v2";

async function mondayQuery(query, variables = {}) {
  const res = await fetch(API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: API_TOKEN,
      "API-Version": "2024-01",
    },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json();
  if (json.errors) throw new Error(JSON.stringify(json.errors, null, 2));
  return json.data;
}

// Fetch all contacts with pagination
async function getAllContacts() {
  const contacts = [];
  let cursor = null;

  console.log("📋 Fetching all contacts...");

  do {
    const query = `
      query ($boardId: ID!, $cursor: String) {
        boards(ids: [$boardId]) {
          items_page(limit: 100, cursor: $cursor) {
            cursor
            items {
              id
              name
              column_values(ids: ["${LEFT_ACCOUNT_COLUMN_ID}", "${RIGHT_ACCOUNT_COLUMN_ID}"]) {
                id
                text
                value
              }
            }
          }
        }
      }
    `;
    const data = await mondayQuery(query, {
      boardId: CONTACTS_BOARD_ID,
      cursor,
    });
    const page = data.boards[0].items_page;
    contacts.push(...page.items);
    cursor = page.cursor;
    console.log(`  Fetched ${contacts.length} contacts so far...`);
  } while (cursor);

  return contacts;
}

// Find the Accounts board ID from the connect_boards column settings
async function getAccountsBoardId() {
  const query = `
    query ($boardId: ID!) {
      boards(ids: [$boardId]) {
        columns {
          id
          type
          settings_str
        }
      }
    }
  `;
  const data = await mondayQuery(query, { boardId: CONTACTS_BOARD_ID });
  const col = data.boards[0].columns.find(
    (c) => c.id === LEFT_ACCOUNT_COLUMN_ID,
  );
  if (!col) throw new Error(`Column ${LEFT_ACCOUNT_COLUMN_ID} not found`);
  const settings = JSON.parse(col.settings_str);
  const boardIds = settings.boardIds;
  if (!boardIds || boardIds.length === 0)
    throw new Error("No linked board found in connect_boards column");
  console.log(`🔗 Linked Accounts board ID: ${boardIds[0]}`);
  return String(boardIds[0]);
}

// Fetch all items from the Accounts board and build a name -> id map
async function getAccountsMap(accountsBoardId) {
  const accountMap = {};
  let cursor = null;

  console.log("🏢 Fetching all accounts...");

  do {
    const query = `
      query ($boardId: ID!, $cursor: String) {
        boards(ids: [$boardId]) {
          items_page(limit: 100, cursor: $cursor) {
            cursor
            items {
              id
              name
            }
          }
        }
      }
    `;
    const data = await mondayQuery(query, { boardId: accountsBoardId, cursor });
    const page = data.boards[0].items_page;
    for (const item of page.items) {
      accountMap[item.name.trim().toLowerCase()] = item.id;
    }
    cursor = page.cursor;
  } while (cursor);

  console.log(`  Found ${Object.keys(accountMap).length} accounts`);
  return accountMap;
}

// Check if the left Account column is blank
function isBlank(columnValue) {
  if (!columnValue) return true;
  const val = columnValue.value;
  if (!val || val === "null" || val === '{"item_ids":[]}') return true;
  try {
    const parsed = JSON.parse(val);
    if (parsed.item_ids && parsed.item_ids.length === 0) return true;
  } catch {}
  return false;
}

// Update the connect_boards column for a contact
async function updateAccountColumn(itemId, linkedItemId) {
  const query = `
    mutation ($boardId: ID!, $itemId: ID!, $columnId: String!, $value: JSON!) {
      change_column_value(
        board_id: $boardId,
        item_id: $itemId,
        column_id: $columnId,
        value: $value
      ) {
        id
      }
    }
  `;
  const value = JSON.stringify({ item_ids: [parseInt(linkedItemId)] });
  await mondayQuery(query, {
    boardId: CONTACTS_BOARD_ID,
    itemId: String(itemId),
    columnId: LEFT_ACCOUNT_COLUMN_ID,
    value,
  });
}

async function main() {
  console.log("🚀 Monday.com Account Sync\n");

  const [contacts, accountsBoardId] = await Promise.all([
    getAllContacts(),
    getAccountsBoardId(),
  ]);

  const accountMap = await getAccountsMap(accountsBoardId);

  let updated = 0;
  let skipped_has_value = 0;
  let skipped_no_match = 0;
  let skipped_no_text = 0;
  let errors = 0;

  console.log(`\n🔄 Processing ${contacts.length} contacts...\n`);

  for (const contact of contacts) {
    const leftCol = contact.column_values.find(
      (c) => c.id === LEFT_ACCOUNT_COLUMN_ID,
    );
    const rightCol = contact.column_values.find(
      (c) => c.id === RIGHT_ACCOUNT_COLUMN_ID,
    );

    // Skip if left column already has a value
    if (!isBlank(leftCol)) {
      skipped_has_value++;
      continue;
    }

    // Skip if right column has no text
    const rightText = rightCol?.text?.trim();
    if (!rightText || rightText === "-") {
      skipped_no_text++;
      continue;
    }

    // Look up the account by name (case-insensitive)
    const matchedId = accountMap[rightText.toLowerCase()];
    if (!matchedId) {
      console.log(
        `  ⚠️  No account match for "${rightText}" (contact: ${contact.name})`,
      );
      skipped_no_match++;
      continue;
    }

    try {
      await updateAccountColumn(contact.id, matchedId);
      console.log(`  ✅ Updated: ${contact.name} → ${rightText}`);
      updated++;

      // Avoid hitting rate limits
      await new Promise((r) => setTimeout(r, 200));
    } catch (err) {
      console.log(`  ❌ Error updating ${contact.name}: ${err.message}`);
      errors++;
    }
  }

  console.log(`
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
✅ Updated:               ${updated}
⏭️  Already had value:     ${skipped_has_value}
⚠️  No matching account:   ${skipped_no_match}
➖ No text value:          ${skipped_no_text}
❌ Errors:                 ${errors}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  `);
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
