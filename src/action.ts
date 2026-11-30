import * as core from '@actions/core';
import * as util from 'util';
import * as child_process from 'child_process';
import {validateSubscription} from './subscription';

class GitArgs {
  constructor(
    readonly ref: string,
    readonly directory: string
  ) {
    core.debug(`GitArgs.ref: ${ref}`);
    core.debug(`GitArgs.directory: ${directory}`);

    if (ref.startsWith('-')) {
      throw new Error(`Invalid ref '${ref}': must not start with '-'.`);
    }
  }

  /** Builds the argument list for a git invocation within the directory. */
  args(...rest: string[]): string[] {
    return ['-C', this.directory, ...rest];
  }
}

async function git(args: string[]) {
  core.debug(`executing: git ${args.join(' ')}`);

  // execFile does not spawn a shell, so values are never interpreted.
  const {stdout, stderr} = await util.promisify(child_process.execFile)(
    'git',
    args
  );
  if (stderr) console.error(stderr);
  return stdout;
}

function annotatedTag(message: string, g: GitArgs) {
  core.info('Creating annotated tag...');
  return git(g.args('tag', '-a', '-f', '-m', message, g.ref));
}

function lightweightTag(g: GitArgs) {
  core.info('Creating lightweight tag...');
  return git(g.args('tag', '-f', g.ref));
}

function forceBranch(g: GitArgs) {
  core.info('Updating branch...');
  return git(g.args('branch', '-f', g.ref));
}

async function setupUser(g: GitArgs) {
  core.info('Setting up git user...');

  const {GITHUB_ACTOR} = process.env;
  core.debug(`GITHUB_ACTOR: ${GITHUB_ACTOR}`);

  await git(g.args('config', 'user.name', `${GITHUB_ACTOR}`));
  await git(
    g.args('config', 'user.email', `${GITHUB_ACTOR}@users.noreply.github.com`)
  );
}

async function run() {
  try {
    await validateSubscription();

    const g = new GitArgs(
      core.getInput('ref') || core.getInput('tag-name') || 'latest',
      core.getInput('git-directory')
    );

    const branch = core.getBooleanInput('force-branch', {required: true});
    const message = core.getInput('description');

    if (branch && message)
      core.warning(
        "You can't set a message when updating a branch, the message will be ignored."
      );

    core.debug(`branch: ${branch}`);
    core.debug(`message: ${message}`);

    core.info(`Running git commands within ${g.directory}`);
    core.info(`Using '${g.ref}' as tag name.`);

    await setupUser(g);

    if (branch) await forceBranch(g);
    else if (message) await annotatedTag(message, g);
    else await lightweightTag(g);

    if (branch) core.info('Force-pushing updated branch to repo...');
    else core.info('Pushing updated tag to repo...');
    await git(g.args('push', '--force', 'origin', g.ref));
  } catch (error) {
    core.setFailed(
      error instanceof Error
        ? error.message
        : typeof error === 'string'
          ? error
          : JSON.stringify(error)
    );
  }
}

run();
