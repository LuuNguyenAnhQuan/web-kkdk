// Phần tính của khung chat: tìm theo họ tên, tên trùng, ghép trang tin, tin mới.
import assert from "node:assert/strict";
import test from "node:test";
import { findByName, freshRooms, mergeMessages, personName, plain } from "../app/lib/chat.ts";

const people = [
  { id: 1, username: "an1", name: "Nguyễn Văn Đạt" },
  { id: 2, username: "an2", name: "nguyễn văn  đạt" },
  { id: 3, username: "ha", name: "Trần Thị Hà" },
];

test("tìm họ tên không cần gõ dấu, không cần đúng thứ tự", () => {
  assert.equal(plain("  Nguyễn  Văn ĐẠT "), "nguyen van dat");
  assert.deepEqual(findByName(people, "dat nguyen").map((p) => p.id), [1, 2]);
  assert.deepEqual(findByName(people, "Hà").map((p) => p.id), [3]);
  assert.deepEqual(findByName(people, "xyz"), []);
});

test("trùng họ tên thì ghi kèm tên đăng nhập", () => {
  assert.equal(personName(people, 1), "Nguyễn Văn Đạt (an1)");
  assert.equal(personName(people, 3), "Trần Thị Hà");
});

test("ghép trang tin: giữ tin cũ, cập nhật tin thu hồi", () => {
  const m = (id, recalled = 0) => ({ id, recalled });
  assert.deepEqual(mergeMessages([m(1), m(2), m(3)], [m(2, 1), m(3), m(4)]), [m(1), m(2, 1), m(3), m(4)]);
  assert.deepEqual(mergeMessages([m(5), m(6)], [m(3), m(4)]).map((x) => x.id), [3, 4, 5, 6]);
  assert.deepEqual(mergeMessages([m(1)], []), [m(1)]);
});

test("chỉ báo phòng có thêm tin chưa đọc", () => {
  const state = (...unread) => ({ rooms: unread.map((n, i) => ({ id: i, unread: n })) });
  assert.deepEqual(freshRooms(state(1, 2), state(1, 3, 1)).map((r) => r.id), [1, 2]);
  assert.deepEqual(freshRooms(state(4), state(0)), []);
});
