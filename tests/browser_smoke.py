"""Browser smoke test (demo and dry run only). Requires Playwright."""
import os
from playwright.sync_api import expect, sync_playwright

url = os.environ.get("ATLAS_SMOKE_URL", "http://127.0.0.1:8000/")
cli = os.environ.get("ATLAS_BROWSER")
request = "Habit集計の境界条件を改善してください。"
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=cli, headless=True)
    page = b.new_page(viewport={"width": 1440, "height": 900})
    page.set_default_timeout(6500)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(url, wait_until="networkidle")
    expect(page.get_by_text("Dev Atlas", exact=True)).to_be_visible()
    canvas = page.get_by_role("main", name="アーキテクチャマップ")
    expect(canvas.locator('[data-node-id="allinone"]')).to_be_visible()
    canvas.get_by_role("button", name="allinoneの内側を表示").click()
    expect(canvas.locator('[data-node-id="allinone.api"]')).to_be_visible()
    canvas.get_by_role("button", name="サーバー部の内側を表示").click()
    node = canvas.locator('[data-node-id="allinone.habit"]')
    node.locator(".node-main").click()
    expect(page.locator(".compose .target")).to_have_text("allinone › サーバー部 › Habit集計API")
    page.get_by_role("textbox", name="実装依頼", exact=True).fill(request)
    page.get_by_role("button", name="プロンプトを確認").click()
    dialog = page.get_by_role("dialog")
    expect(dialog).to_be_visible()
    prompt = dialog.get_by_role("textbox", name="生成されたプロンプト").input_value()
    assert "src/backend/routes/habits.py" in prompt
    assert "allinone > サーバー部 > Habit集計API" in prompt
    assert prompt.endswith(request)
    dialog.get_by_role("button", name="ドライラン").click()
    expect(dialog.get_by_role("status")).to_contain_text("未送信")
    expect(dialog.get_by_text("サンプルでは実行できません。", exact=False)).to_be_visible()
    dialog.get_by_role("button", name="閉じる").click()
    canvas.get_by_role("button", name="全体図", exact=True).click()
    expect(canvas.locator('[data-node-id="allinone"]')).to_be_visible()
    node = canvas.locator('[data-node-id="allinone"]')
    node.hover()
    page.mouse.wheel(0, -140)
    expect(canvas.locator('[data-node-id="allinone.api"]')).to_be_visible()
    assert not errors, errors
    b.close()
print("Browser smoke passed (demo)")
