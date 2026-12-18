import { execFileSync } from "node:child_process";

const paths = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" }).split("\0");
const blocked = paths.filter(path =>
  /(^|\/)tmp\/|\.(?:sqlite3?|db)(?:-.*)?$|\.(?:dump|bak|miso|miso\.partial)$|(^|\/)(?:backup\.key|miso-backoffice\.local\.json)$/i.test(path)
  || /(^|\/)\.env(?!\.example$)[^/]*$/i.test(path)
);
if (blocked.length) {
  console.error(`로컬 업무 자료 또는 설정 파일 ${blocked.length}개가 Git에 포함되어 있습니다. git status로 확인하고 추적을 해제하세요.`);
  process.exitCode = 1;
}
