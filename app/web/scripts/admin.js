import { requestAPI, setAppearance, requestDash } from "./utils.js";
import { dialog, error } from "./dialog.js";
import { initSearch } from "./search.js";

window.addEventListener("DOMContentLoaded", init);

async function init () {
	setAppearance();

	document.querySelector("#pool-add").addEventListener("click", handlePoolAddButton);
	document.querySelector("#group-add").addEventListener("click", handleGroupAddButton);
	document.querySelector("#user-add").addEventListener("click", handleUserAddButton);

	await initSearch();
}

class PoolCard extends HTMLElement {
	shadowRoot = null;

	constructor () {
		super();
		const internals = this.attachInternals();
		this.shadowRoot = internals.shadowRoot;

		const configButton = this.shadowRoot.querySelector("#configure-btn");
		if (configButton.classList.contains("clickable")) {
			configButton.onclick = this.handleConfigButton.bind(this);
			configButton.onkeydown = (event) => {
				if (event.key === "Enter") {
					event.preventDefault();
					this.handleConfigButton();
				}
			};
		}

		const deleteButton = this.shadowRoot.querySelector("#delete-btn");
		if (deleteButton.classList.contains("clickable")) {
			deleteButton.onclick = this.handleDeleteButton.bind(this);
			deleteButton.onkeydown = (event) => {
				if (event.key === "Enter") {
					event.preventDefault();
					this.handleDeleteButton();
				}
			};
		}
	}

	get name () {
		return this.dataset.name;
	}

	handleConfigButton () {
		const template = this.shadowRoot.querySelector("#config-dialog");
		// members when the dialog was opened, compared against the final member list on confirm
		const initialMembers = [];
		template.content.querySelectorAll("input[name=members]").forEach((input) => {
			initialMembers.push(input.value);
		});

		const d = dialog(template, async (result, form) => {
			if (result === "confirm") {
				const body = {
					config: form.get("config")
				};
				const response = await requestAPI(`/access/pools/${encodeURIComponent(this.name)}/modify`, "POST", config);
				if (response.status !== 200) {
					error(`Attempted to modify pool ${this.name} but got: ${response.status} ${response.error !== undefined ? response.error : ""}`);
				}
				refreshPools();
			}
		});
	}

	handleDeleteButton () {
		const template = this.shadowRoot.querySelector("#delete-dialog");
		dialog(template, async (result, _form) => {
			if (result === "confirm") {
				const response = await requestAPI(`/access/pools/${encodeURIComponent(this.name)}`, "DELETE");
				if (response.status !== 200) {
					error(`Attempted to delete pool ${this.name} but got: ${response.status} ${response.error !== undefined ? response.error : ""}`);
				}
				refreshPools();
			}
		});
	}
}

class GroupCard extends HTMLElement {
	shadowRoot = null;

	constructor () {
		super();
		const internals = this.attachInternals();
		this.shadowRoot = internals.shadowRoot;

		const configButton = this.shadowRoot.querySelector("#configure-btn");
		if (configButton.classList.contains("clickable")) {
			configButton.onclick = this.handleConfigButton.bind(this);
			configButton.onkeydown = (event) => {
				if (event.key === "Enter") {
					event.preventDefault();
					this.handleConfigButton();
				}
			};
		}

		const deleteButton = this.shadowRoot.querySelector("#delete-btn");
		if (deleteButton.classList.contains("clickable")) {
			deleteButton.onclick = this.handleDeleteButton.bind(this);
			deleteButton.onkeydown = (event) => {
				if (event.key === "Enter") {
					event.preventDefault();
					this.handleDeleteButton();
				}
			};
		}
	}

	get name () {
		return this.dataset.name;
	}

	handleConfigButton () {
		const template = this.shadowRoot.querySelector("#config-dialog");
		// members when the dialog was opened, compared against the final member list on confirm
		const initialMembers = [];
		template.content.querySelectorAll("input[name=members]").forEach((input) => {
			initialMembers.push(input.value);
		});

		const d = dialog(template, async (result, form) => {
			if (result === "confirm") {
				const members = form.getAll("members");
				for (const user of members) {
					if (!initialMembers.includes(user)) {
						const response = await requestAPI(`/access/groups/${encodeURIComponent(this.name)}/users/${encodeURIComponent(user)}`, "POST");
						if (response.status !== 200) {
							error(`Attempted to add ${user} to group ${this.name} but got: ${response.status} ${response.error !== undefined ? response.error : ""}`);
						}
					}
				}
				for (const user of initialMembers) {
					if (!members.includes(user)) {
						const response = await requestAPI(`/access/groups/${encodeURIComponent(this.name)}/users/${encodeURIComponent(user)}`, "DELETE");
						if (response.status !== 200) {
							error(`Attempted to remove ${user} from group ${this.name} but got: ${response.status} ${response.error !== undefined ? response.error : ""}`);
						}
					}
				}
				refreshGroups();
			}
		});

		const memberList = d.querySelector("#members");
		const memberRow = d.querySelector("#member-row");
		const newMember = d.querySelector("#new-member");
		const addMember = d.querySelector("#add-member");

		// setup new member select with the users in the users table which are not already members
		document.querySelectorAll("#user-container > user-card").forEach((card) => {
			if (!initialMembers.includes(card.dataset.name)) {
				newMember.add(new Option(card.dataset.name));
			}
		});
		newMember.selectedIndex = -1;

		// on add, move the selected user from the select to the member list
		addMember.onclick = () => {
			const user = newMember.value;
			if (user) {
				const row = memberRow.content.querySelector(".member").cloneNode(true);
				row.querySelector("p").innerText = user;
				row.querySelector(".remove-member").alt = `remove ${user}`;
				row.querySelector("input[name=members]").value = user;
				memberList.append(row);
				newMember.remove(newMember.selectedIndex);
				newMember.selectedIndex = -1;
			}
		};
		addMember.onkeydown = (event) => {
			if (event.key === "Enter") {
				event.preventDefault();
				addMember.click();
			}
		};

		// on remove, move the user from the member list back to the select
		memberList.addEventListener("click", (event) => {
			if (event.target.classList.contains("remove-member")) {
				const row = event.target.closest(".member");
				newMember.add(new Option(row.querySelector("input[name=members]").value));
				newMember.selectedIndex = -1;
				row.remove();
			}
		});
		memberList.addEventListener("keydown", (event) => {
			if (event.key === "Enter" && event.target.classList.contains("remove-member")) {
				event.preventDefault();
				event.target.click();
			}
		});
	}

	handleDeleteButton () {
		const template = this.shadowRoot.querySelector("#delete-dialog");
		dialog(template, async (result, _form) => {
			if (result === "confirm") {
				const response = await requestAPI(`/access/groups/${encodeURIComponent(this.name)}`, "DELETE");
				if (response.status !== 200) {
					error(`Attempted to delete group ${this.name} but got: ${response.status} ${response.error !== undefined ? response.error : ""}`);
				}
				refreshGroups();
				refreshPools();
			}
		});
	}
}

class UserCard extends HTMLElement {
	shadowRoot = null;

	constructor () {
		super();
		const internals = this.attachInternals();
		this.shadowRoot = internals.shadowRoot;

		const configButton = this.shadowRoot.querySelector("#configure-btn");
		if (configButton.classList.contains("clickable")) {
			configButton.onclick = this.handleConfigButton.bind(this);
			configButton.onkeydown = (event) => {
				if (event.key === "Enter") {
					event.preventDefault();
					this.handleConfigButton();
				}
			};
		}

		const deleteButton = this.shadowRoot.querySelector("#delete-btn");
		if (deleteButton.classList.contains("clickable")) {
			deleteButton.onclick = this.handleDeleteButton.bind(this);
			deleteButton.onkeydown = (event) => {
				if (event.key === "Enter") {
					event.preventDefault();
					this.handleDeleteButton();
				}
			};
		}
	}

	get name () {
		return this.dataset.name;
	}

	handleConfigButton () {
		const template = this.shadowRoot.querySelector("#config-dialog");
		dialog(template, async (result, form) => {
			if (result === "confirm") {
				const body = {
					cn: form.get("cn"),
					sn: form.get("sn"),
					mail: form.get("mail")
				};
				const response = await requestAPI(`/access/users/${encodeURIComponent(this.name)}/modify`, "POST", body);
				if (response.status !== 200) {
					error(`Attempted to modify user ${this.name} but got: ${response.status} ${response.error !== undefined ? response.error : ""}`);
				}
				refreshUsers();
			}
		});
	}

	handleDeleteButton () {
		const template = this.shadowRoot.querySelector("#delete-dialog");
		dialog(template, async (result, _form) => {
			if (result === "confirm") {
				const response = await requestAPI(`/access/users/${encodeURIComponent(this.name)}`, "DELETE");
				if (response.status !== 200) {
					error(`Attempted to delete user ${this.name} but got: ${response.status} ${response.error !== undefined ? response.error : ""}`);
				}
				refreshUsers();
				refreshGroups();
			}
		});
	}
}

customElements.define("pool-card", PoolCard);
customElements.define("group-card", GroupCard);
customElements.define("user-card", UserCard);

async function refreshPools () {
	const pools = await requestDash("/admin/pools", "GET");
	if (pools.status !== 200) {
		error(`Error fetching pools: ${pools.status} ${pools.error !== undefined ? pools.error : ""}`);
	}
	else {
		const container = document.querySelector("#pool-container");
		container.setHTMLUnsafe(pools.data);
		document.querySelector("#pool-search").search();
	}
}

function handlePoolAddButton () {
	const template = document.querySelector("#create-pool-dialog");
	dialog(template, async (result, form) => {
		if (result === "confirm") {
			const poolname = form.get("poolname");
			const response = await requestAPI(`/access/pools/${encodeURIComponent(poolname)}`, "POST");
			if (response.status !== 200) {
				error(`Attempted to create new pool ${poolname} but got: ${response.status} ${response.error !== undefined ? response.error : ""}`);
			}
			refreshPools();
		}
	});
}

async function refreshGroups () {
	const groups = await requestDash("/admin/groups", "GET");
	if (groups.status !== 200) {
		error(`Error fetching groups: ${groups.status} ${groups.error !== undefined ? groups.error : ""}`);
	}
	else {
		const container = document.querySelector("#group-container");
		container.setHTMLUnsafe(groups.data);
		document.querySelector("#group-search").search();
	}
}

function handleGroupAddButton () {
	const template = document.querySelector("#create-group-dialog");
	dialog(template, async (result, form) => {
		if (result === "confirm") {
			const groupname = form.get("groupname");
			const response = await requestAPI(`/access/groups/${encodeURIComponent(groupname)}`, "POST");
			if (response.status !== 200) {
				error(`Attempted to create new group ${groupname} but got: ${response.status} ${response.error !== undefined ? response.error : ""}`);
			}
			refreshGroups();
		}
	});
}

async function refreshUsers () {
	const users = await requestDash("/admin/users", "GET");
	if (users.status !== 200) {
		error(`Error fetching users: ${users.status} ${users.error !== undefined ? users.error : ""}`);
	}
	else {
		const container = document.querySelector("#user-container");
		container.setHTMLUnsafe(users.data);
		document.querySelector("#user-search").search();
	}
}

function handleUserAddButton () {
	const template = document.querySelector("#create-user-dialog");
	dialog(template, async (result, form) => {
		if (result === "confirm") {
			const username = form.get("username");
			const body = {
				cn: form.get("cn"),
				sn: form.get("sn"),
				mail: form.get("mail"),
				password: form.get("password")
			};
			const response = await requestAPI(`/access/users/${encodeURIComponent(username)}`, "POST", body);
			if (response.status !== 200) {
				error(`Attempted to create new user ${username} but got: ${response.status} ${response.error !== undefined ? response.error : ""}`);
			}
			refreshUsers();
		}
	});
}
