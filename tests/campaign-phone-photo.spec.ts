import { test, expect } from "@playwright/test";
import { ConnectionError, retryConnection } from "../src/activate/data-client";

test("Mất kết nối thì gửi lại; lỗi thật từ máy chủ thì không", async () => {
  let calls = 0;
  expect(await retryConnection(async () => { if (++calls < 3) throw new ConnectionError("mất mạng"); return "ok"; }, [1, 1])).toBe("ok"); expect(calls).toBe(3);
  calls = 0;
  await expect(retryConnection(async () => { calls++; throw new Error("Phiên tạo đã hết hạn."); }, [1, 1])).rejects.toThrow("hết hạn"); expect(calls).toBe(1);
});
