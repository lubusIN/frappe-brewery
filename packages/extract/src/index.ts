export {
  discoverAppName,
  extractFromDirectory,
  extractFromGit,
  extractFromLocal,
} from "./extract.js";

export {
  getCurrentBranch,
  getHeadCommit,
  getRemoteBranches,
  getRemoteDefaultBranch,
  getRemoteTags,
  systemGitRunner,
} from "./git.js";

export {
  embedIconAsDataUrl,
  findIconLocation,
  formatIcon,
  getIconCandidates,
  toRawGitHubUrl,
} from "./icons.js";

export {
  detectLicenseFromText,
  extractAppDescription,
  extractAppLogoFromHooks,
  extractAppName,
  extractAppTitle,
  extractFrappeDependencies,
  extractHooksLicense,
  extractInitVersion,
  extractPyprojectLicense,
  extractPyprojectName,
  extractPyprojectVersion,
  extractRepoNameFromSource,
  extractRequiredApps,
  normalizeLicense,
  parseHooks,
  parseRepoUrl,
  resolveAssetPath,
  toSlug,
  tryParseGitHubRepoUrl,
} from "./parse.js";

export {
  addDevelopInstallBranch,
  extractCiFrappeVersions,
  extractDependencyFrappeVersions,
  getFrappeVersionFromBranchName,
  getMinFrappeVersion,
  inspectDirectoryCompatibility,
  parseFrappeDependencyVersions,
  selectInstallBranches,
} from "./compat.js";

export {
  deriveCompatibilityFromReleases,
  extractReleaseFromDirectory,
  extractReleaseFromRemote,
  extractReleasesFromGit,
  getReleaseBranches,
  matchBranchForTag,
  selectLatestTagsByMajor,
} from "./releases.js";

export type {
  AppRelease,
  BranchCompatibility,
  DerivedCompatibility,
  ExtractDirectoryOptions,
  ExtractedAppInfo,
  ExtractGitOptions,
  ExtractLocalOptions,
  GitHubFallbackMeta,
  GitResult,
  GitRunner,
  IconMode,
  LatestReleaseRef,
  ParsedHooks,
  ReleaseChannel,
  RepoRef,
} from "./types.js";
