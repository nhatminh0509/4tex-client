---
phase: 3
title: "Call trace khi RPC hỗ trợ"
status: completed
priority: P2
effort: "0.5d"
dependencies: [1]
---

# Phase 3: Call trace khi RPC hỗ trợ

## Goal

Khi RPC của chain hỗ trợ `debug_traceTransaction` với `callTracer`, dựng cây call lồng nhau trong đó mỗi call và revert đều được decode. Khi RPC không hỗ trợ thì trả về một trạng thái rõ ràng thay vì báo lỗi.

## Files to Create / Modify

- Create: `src/explorer/trace.ts`:
  - `fetchCallTrace(client, hash)` gửi `client.request({ method: 'debug_traceTransaction', params: [hash, { tracer: 'callTracer' }] })`. Kết quả là `{ status: 'ok', root } | { status: 'unsupported', reason } | { status: 'error', message }`. Các lỗi kiểu "method not found/not supported/not available", mã `-32601`/`-32004`, HTTP 403/405, hoặc chuỗi lỗi giống thế đều được xếp vào `unsupported`.
  - Kiểu `CallFrame` gồm `type` (CALL/STATICCALL/DELEGATECALL/CREATE...), `from`, `to`, `value`, `gas`, `gasUsed`, `input`, `output`, `error`, `revertReason` và `calls`.
  - `decodeTrace(root, resolver)`: gom toàn bộ `to` trong cây, resolve ABI (dùng lại `resolveAbi` và `lookupSignatures` của phase 1, cùng cache) rồi decode input, output (theo `outputs` của hàm) và revert (dùng `decodeRevert`). Với `DELEGATECALL` thì decode theo ABI của `to`, tức là implementation.
  - Cache kết quả "unsupported" theo chainId và URL RPC trong phiên để không gọi lại cho mỗi tx.
- Create test: `src/explorer/trace.test.ts`: một mẫu `callTracer` JSON (lấy từ anvil trong lúc làm phase 5 hoặc dựng tay theo đúng định dạng của geth), cùng các trường hợp lỗi được xếp vào `unsupported` và `error`.

## Tasks & Steps

1. Viết `fetchCallTrace` cùng hàm phân loại lỗi, kèm test bằng các lỗi viem giả (`MethodNotFoundRpcError`, `MethodNotSupportedRpcError`, `HttpRequestError` 403).
2. Viết `decodeTrace` và test: cây 3 tầng (router → PoolManager → hook), hook revert có custom error trong ABI do người dùng dán.
3. Dùng `revertReason` có sẵn của tracer khi không decode được `output`.

## Verification

- `npm test`, `npm run typecheck`.
- Tiêu chí chấp nhận 6 được kiểm tra thật ở phase 5 (fork test trên anvil) và trên UI ở phase 4.

## Risks

- Một số RPC có `debug_traceTransaction` nhưng giới hạn thời gian hoặc kích thước: hiển thị `error` cùng thông báo của RPC, các phần cơ bản vẫn hiện.
- Các trace rất lớn: decode theo lô với cache, còn UI chỉ render các node đang mở (phase 4).

## Todo

- [x] `fetchCallTrace` và phân loại `unsupported`/`error`
- [x] `decodeTrace` (input, output, revert, DELEGATECALL)
- [x] Cache "unsupported" theo chain và RPC
- [x] Unit test và typecheck qua
