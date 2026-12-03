---
Title: "Server Setup, Part I: SSH and Git"
Date: 2025-06-16
summary: Key-based SSH login, a host alias for the server, and Git with GitHub over SSH.
topic: Research infrastructure
Categories:
- Guide
- LLM
Commentable: true
series: configure server
pager: true
---

_This series records how I set up a remote GPU server for deep learning work. Part I covers SSH and Git; [Part II](../guide_env/) covers Python environments._

## Prerequisites

- The server's address (for example `111.111.111.111`), a username, and an initial password from the administrator.
- A terminal with OpenSSH. This is built into macOS, Linux, and Windows 10 and later.

## Key-based login

Logging in with a key pair is more convenient than a password and also more secure.

### 1. Generate a key pair on your local machine

```bash
ssh-keygen -t ed25519 -C "your_email@example.com"
```

Accept the default location (`~/.ssh/id_ed25519`). A passphrase is optional; if you set one, `ssh-agent` can cache it so you are not asked on every connection. If the server only accepts RSA keys, use `ssh-keygen -t rsa -b 4096` instead and replace `id_ed25519` with `id_rsa` below.

### 2. Install the public key on the server

The simplest way is `ssh-copy-id`, which asks for your password once:

```bash
ssh-copy-id your_username@111.111.111.111
```

If `ssh-copy-id` is not available, do the same thing by hand. Print the public key locally with `cat ~/.ssh/id_ed25519.pub`, then log in to the server and append it to `authorized_keys`:

```bash
ssh your_username@111.111.111.111
mkdir -p ~/.ssh
chmod 700 ~/.ssh
echo "PASTE_PUBLIC_KEY_HERE" >> ~/.ssh/authorized_keys
chmod 600 ~/.ssh/authorized_keys
```

The `chmod` steps are necessary. By default, `sshd` ignores `authorized_keys` if the file or the `~/.ssh` directory can be written by other users, and falls back to asking for a password.

### 3. Verify

```bash
ssh your_username@111.111.111.111
```

The login should now succeed without a password prompt.

## A host alias

To avoid typing the address and username each time, add an entry to `~/.ssh/config` on your local machine:

```text
Host llm_server
    HostName 111.111.111.111
    User your_username
    IdentityFile ~/.ssh/id_ed25519
```

`ssh llm_server` now opens a session, and the same alias works with `scp`, `rsync`, and `git`.

## VS Code

Install the **Remote - SSH** extension, open the command palette (`F1`), run **Remote-SSH: Connect to Host**, and choose `llm_server`. VS Code reads the same `~/.ssh/config`. Cursor works the same way.

## Git and GitHub

### Install and configure Git

Most Linux distributions ship with Git; otherwise install it with the package manager (for example `sudo apt install git`) and check with `git --version`. Then set the name and email recorded in your commits:

```bash
git config --global user.name "Your Name"
git config --global user.email "your@email.com"
```

### Authenticate to GitHub over SSH

GitHub has to recognize a key on the machine where you run `git`. The key you created above lives on your laptop, so the server needs its own. On the server, run `ssh-keygen -t ed25519` again, print the public key with `cat ~/.ssh/id_ed25519.pub`, and add it on GitHub under **Settings → SSH and GPG keys → New SSH key**.

An alternative is agent forwarding: add `ForwardAgent yes` to the `llm_server` entry in your local `~/.ssh/config`, and the server will use your local key for the duration of the session. Only do this on servers you trust, since an administrator of the server can use the forwarded agent while you are connected.

Test the connection from the server:

```bash
ssh -T git@github.com
```

GitHub replies with a greeting that includes your username.

### Signing in from VS Code

If you would rather use the Source Control panel than the command line, click the **Accounts** icon in the lower-left corner of VS Code, choose **Sign in with GitHub**, and approve the request in the browser.

### Command reference

**Setup and remotes**

| Task                         | Command                                              |
| ---------------------------- | ---------------------------------------------------- |
| Initialize a repository      | `git init`                                           |
| Clone a repository           | `git clone git@github.com:user/repo.git`             |
| Add a remote                 | `git remote add origin git@github.com:user/repo.git` |
| Show remotes                 | `git remote -v`                                      |
| Change a remote's URL        | `git remote set-url origin NEW_URL`                  |
| Show configuration           | `git config --list`                                  |

**Everyday work**

| Task                         | Command                        |
| ---------------------------- | ------------------------------ |
| Show status                  | `git status`                   |
| Stage a file / all changes   | `git add FILE` / `git add .`   |
| Commit                       | `git commit -m "Message"`      |
| Pull                         | `git pull`                     |
| Push                         | `git push`                     |
| Push a branch                | `git push origin BRANCH`       |
| Show history                 | `git log --oneline --graph`    |

**Branches and tags**

| Task                         | Command                        |
| ---------------------------- | ------------------------------ |
| List branches                | `git branch`                   |
| Switch to a branch           | `git switch BRANCH`            |
| Create and switch            | `git switch -c BRANCH`         |
| Merge into current branch    | `git merge BRANCH`             |
| Delete a merged branch       | `git branch -d BRANCH`         |
| Create / push a tag          | `git tag v1.0` / `git push origin v1.0` |

**Comparing and undoing**

| Task                                   | Command                    |
| -------------------------------------- | -------------------------- |
| Unstaged changes                       | `git diff`                 |
| Staged changes                         | `git diff --staged`        |
| Difference between two commits         | `git diff COMMIT1 COMMIT2` |
| Unstage a file                         | `git restore --staged FILE` |
| Discard changes to a file              | `git restore FILE`         |
| Undo last commit, keep changes         | `git reset --soft HEAD~1`  |
| Undo last commit, discard changes      | `git reset --hard HEAD~1`  |

`git restore FILE` and `git reset --hard` permanently discard uncommitted work. `git switch` and `git restore` replace the older `git checkout BRANCH` and `git checkout -- FILE`, which still work.

[Part II](../guide_env/) sets up the Python environment.
