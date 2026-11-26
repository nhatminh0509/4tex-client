---
title: "Xem call mô phỏng như một transaction đã chạy"
description: "Simulator và tab Simulate của explorer dẫn link tới trang #/simulation, chạy lại call bằng eth_simulateV1 trên một block cố định và hiển thị bằng chính trang xem transaction: Overview, Money flow, Logs, Trace (debug_traceCall), Contracts & ABI."
status: completed
priority: P2
effort: 1d
branch: develop
tags: [feature, frontend, explorer, simulation]
blockedBy: []
blocks: []
created: 2026-11-26
---

# Xem call mô phỏng như một transaction đã chạy

## Tổng quan

Trang xem transaction (`TxView`) dựng từ `TxDetails` (tx, receipt, block, log đã decode, transfer, revert) và một trace query. Một call mô phỏng bằng `eth_simulateV1` trả về đủ dữ liệu để dựng `TxDetails` tương đương, còn trace lấy bằng `debug_traceCall` (cùng định dạng `callTracer`). Trang mới `#/simulation` nhận input qua URL, chạy lại mô phỏng và dùng lại `TxBody` của explorer.

## Kết quả mong muốn và tiêu chí chấp nhận

1. Simulator và tab Simulate của explorer có nút "View as transaction" sau khi chạy, dẫn tới `#/simulation?...`.
2. Link ghi đủ input: chain, from, to, data, value, gas, block, state override, RPC riêng (nếu có). Block luôn được ghi cố định, nên mở lại link cho cùng kết quả.
3. Trang hiện các tab Overview, Money flow, Logs, Trace, Contracts & ABI như transaction thật. Overview ghi rõ đây là mô phỏng: không có hash thật, không có số xác nhận, phí là ước tính theo base fee của block.
4. Call revert hiện lý do decode từ revert data của mô phỏng.
5. Trace chỉ chạy khi bấm nút, thử RPC của người dùng rồi RPC trace mặc định của chain. RPC không hỗ trợ thì báo rõ.
6. Typecheck sạch, toàn bộ test pass, có test cho route, dựng `TxDetails` và tham số `debug_traceCall`.

## Không làm

- Không mang ABI dán trong Simulator vào link (ABI có thể rất dài). Trang dùng ABI đã lưu và nguồn public như explorer; tab Contracts & ABI vẫn cho thêm ABI.
- Không mô phỏng nhiều transaction liên tiếp.

## Các phase

| # | Phase | Status |
|---|-------|--------|
| 1 | Route `#/simulation`: kiểu `SimulationQuery`, parse/href, test | Completed |
| 2 | `src/explorer/simulate-tx.ts`: dựng `TxDetails` từ `eth_simulateV1`; trace bằng `debug_traceCall`; tách phần làm giàu dữ liệu dùng chung với `useTxDetails` | Completed |
| 3 | Hook `useSimulationDetails` trả về cùng dạng với `useTxDetails`; `SimulationView` dùng lại `TxBody` với cờ `simulated` | Completed |
| 4 | Nút dẫn link trong Simulator và tab Simulate; cố định block khi chạy | Completed |
| 5 | Tool, App, i18n; typecheck, test, kiểm tra trên trình duyệt | Completed |

## Rủi ro

- RPC công khai có thể không có `eth_simulateV1` hoặc `debug_traceCall`: trang báo lỗi rõ ràng, giống trang Simulator.
- Với `validation: false`, phí trong block mô phỏng có thể bằng 0, nên phí hiển thị được ước tính từ base fee của block gốc.
