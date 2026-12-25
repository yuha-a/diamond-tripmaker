"""Chromium smoke test using a mocked Google SDK response, no paid requests."""
from playwright.sync_api import sync_playwright
import os
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or None,args=['--no-sandbox'])
    page=browser.new_page(viewport={'width':390,'height':844})
    errors=[]
    page.on('pageerror',lambda err: errors.append(str(err)))
    # Intercept only the official SDK URL. No real API call or key is used.
    page.route('https://maps.googleapis.com/maps/api/js?**', lambda route: route.fulfill(content_type='application/javascript',body="""
       window.google={maps:{importLibrary:async name=>({Route:{computeRoutes:async req=>{
          window.mockCalls=(window.mockCalls||0)+1;
          window.lastReq=req;
          const start=req.departureTime||new Date(req.arrivalTime.getTime()-40*60000);
          return {routes:[{durationMillis:40*60000,localizedValues:{transitFare:'350 Ft'},legs:[{steps:[
            {travelMode:'WALKING',staticDurationMillis:5*60000,distanceMeters:360},
            {travelMode:'TRANSIT',transitDetails:{departureTime:new Date(start.getTime()+5*60000),arrivalTime:new Date(start.getTime()+35*60000),
            departureStop:{name:'テスト乗車駅'},arrivalStop:{name:'テスト降車駅'},transitLine:{shortName:'M2',name:'Test Metro',vehicle:{name:'地下鉄'},agencies:[{name:'BKK',url:'https://bkk.hu/'}]}}}
          ]}]},{durationMillis:50*60000,legs:[{steps:[{travelMode:'WALKING',staticDurationMillis:50*60000}]}]}]};
       }}})}}; window.diamondMapsReady();
    """))
    page.goto('http://127.0.0.1:8765/')
    page.get_by_role('button',name='設定',exact=True).click()
    page.get_by_role('button',name='APIキー・利用上限を設定').click()
    page.locator('input[name="key"]').fill('AIzaTESTKEY_012345678901234567890')
    page.locator('input[name="limit"]').fill('3')
    page.get_by_role('button',name='保存',exact=True).click()
    assert page.get_by_text('APIキー設定済み').is_visible()
    page.get_by_role('button',name='旅行',exact=True).click()
    # Build a test itinerary at a date in the live search window.
    page.evaluate("""() => {
      const d=new Date(Date.now()+86400000).toISOString().slice(0,10);
      data=normalizeBackup({schema:2,trips:[{name:'Test trip',destination:'Budapest, Hungary',zone:'Europe/Budapest',start:d,end:d,spots:[{id:'a',name:'A',stay:15},{id:'b',name:'B',stay:15},{id:'c',name:'C',stay:15}]}]});
      detail=true; tab='旅行';proposal=Planner.build(trip(),{start:'09:00',end:'21:00',buffer:30,order:'registration'});applyPlan();
    }""")
    assert page.locator('.api-lookup').count()==2
    assert page.evaluate("window.mockCalls||0")==0
    page.get_by_role('button',name='経路候補を取得').first.click()
    page.get_by_text('テスト乗車駅').first.wait_for()
    assert page.get_by_text('350 Ft').first.is_visible()
    assert page.get_by_text('旅程の移動枠（30分）を超えています。').first.is_visible()
    assert page.evaluate("window.mockCalls")==1
    assert page.evaluate("window.lastReq.travelMode")=='TRANSIT'
    assert page.get_by_text('候補 2').first.is_visible()
    assert page.get_by_text('Google Maps',exact=True).count()>=1
    # Time switch changes request and clears previous candidates without calling API.
    page.get_by_role('button',name='＋15分').first.click()
    assert page.get_by_text('テスト乗車駅').count()==0
    assert page.evaluate("window.mockCalls")==1
    page.get_by_role('button',name='経路候補を取得').first.click()
    page.get_by_text('テスト乗車駅').first.wait_for()
    assert page.evaluate("window.mockCalls")==2
    # Bulk searches the other leg only, and counts attempts.
    page.once('dialog',lambda d:d.accept())
    page.get_by_role('button',name='未取得の全区間を検索').click()
    page.wait_for_function('window.mockCalls===3')
    page.get_by_text('一括検索終了。',exact=False).wait_for()
    assert page.get_by_text('テスト乗車駅').count()==2
    page.get_by_role('button',name='経路候補を取得').first.click()
    page.get_by_text('このブラウザの月間検索上限に達しました').first.wait_for()
    assert page.evaluate("window.mockCalls")==3
    assert page.evaluate("!JSON.stringify(data).includes('テスト乗車駅') && !JSON.stringify(localStorage).includes('テスト乗車駅') && !JSON.stringify(localStorage).includes('AIzaTESTKEY')")
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
    page.screenshot(path='/tmp/diamond-trip-routes-test.png',full_page=True)
    page.reload()
    assert page.evaluate("!JSON.stringify(data).includes('テスト乗車駅')")
    assert page.evaluate("Routes.usage(localStorage)")==3
    assert not errors,errors
    browser.close()
    print('PASS: browser settings, mocked SDK load, single/alternative/bulk route, time changes, quota, no persistence, mobile width.')
