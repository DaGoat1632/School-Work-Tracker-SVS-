import {
  activityTypeGlyph,
  clubGlyph,
  freeTimeGlyph,
  homeworkTypeGlyph,
  sportGlyph,
  subjectGlyph,
} from "../lib/typeIcons";

function assert(label: string, condition: boolean) {
  if (!condition) {
    console.error(`FAIL ${label}`);
    process.exitCode = 1;
  } else {
    console.log(`ok ${label}`);
  }
}

assert("soccer", sportGlyph("JV Soccer") === "ball-football");
assert("football", sportGlyph("Football practice") === "ball-football");
assert("basketball", sportGlyph("Basketball") === "ball-basketball");
assert("swim", sportGlyph("Swim meet") === "swimming");
assert("swimming", sportGlyph("Swimming") === "swimming");
assert("tennis", sportGlyph("Tennis") === "ball-tennis");
assert("baseball", sportGlyph("Baseball") === "ball-baseball");
assert("softball", sportGlyph("Softball") === "ball-baseball");
assert("volleyball", sportGlyph("Volleyball") === "ball-volleyball");
assert("track", sportGlyph("Track") === "run");
assert("cross country", sportGlyph("Cross country") === "run");
assert("bike", sportGlyph("Bike club") === "bike");
assert("gym", sportGlyph("Gym") === "barbell");
assert("other sport", sportGlyph("Lacrosse") === "trophy");

assert("robotics", clubGlyph("Robotics") === "robot");
assert("debate", clubGlyph("Debate team") === "message-circle");
assert("chess", clubGlyph("Chess") === "chess");
assert("band", clubGlyph("Jazz band") === "music");
assert("drama", clubGlyph("Drama club") === "masks-theater");
assert("art club", clubGlyph("Art club") === "palette");
assert("coding", clubGlyph("Coding club") === "code");
assert("council", clubGlyph("Student council") === "users");
assert("volunteer", clubGlyph("Volunteer hours") === "heart-handshake");
assert("job", clubGlyph("Work shift") === "briefcase");
assert("tutoring", clubGlyph("Math tutoring") === "notebook");
assert("other club", clubGlyph("Gardening") === "calendar-event");
assert("sports category", activityTypeGlyph("Practice", "sports").glyph === "trophy");
assert("job category", activityTypeGlyph("Shift", "job").glyph === "briefcase");

assert("math", subjectGlyph("Algebra 1") === "calculator");
assert("geometry", subjectGlyph("Geometry") === "calculator");
assert("cs before science", subjectGlyph("Computer Science") === "device-laptop");
assert("chemistry", subjectGlyph("Chemistry") === "flask");
assert("history", subjectGlyph("US History") === "building-monument");
assert("english", subjectGlyph("English 10") === "book");
assert("spanish", subjectGlyph("Spanish") === "language");
assert("art class", subjectGlyph("Art") === "palette");
assert("music class", subjectGlyph("Music") === "music");
assert("other class", subjectGlyph("Health") === "notebook");

assert("test type", homeworkTypeGlyph({ type: "test", className: "Math" }).glyph === "clipboard-check");
assert("quiz type", homeworkTypeGlyph({ type: "quiz", className: "Math" }).glyph === "clipboard-check");
assert("project type", homeworkTypeGlyph({ type: "project", className: "Math" }).glyph === "presentation");
assert("reading type", homeworkTypeGlyph({ type: "reading", className: "Math" }).glyph === "book");
assert("homework subject", homeworkTypeGlyph({ type: "homework", className: "Biology" }).glyph === "flask");
assert("done homework", homeworkTypeGlyph({ type: "homework", className: "Math", completed: true }).kind === "done");

assert("sun 4:59", freeTimeGlyph(16 * 60 + 59) === "sun");
assert("moon 5:00", freeTimeGlyph(17 * 60) === "moon");

if (process.exitCode) {
  console.error("Type icon tests failed.");
  process.exit(1);
}
console.log("Type icon tests passed.");
