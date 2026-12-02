-- Demo records are applied only when Liquibase runs with the demo context.
INSERT INTO wallets(address,user_id,is_primary) VALUES('acct_00000000000000000000000000000001','00000000-0000-0000-0000-000000000001',true) ON CONFLICT(address) DO NOTHING;
INSERT INTO user_profiles(user_id,display_name,handle,role_title,bio,country) VALUES('00000000-0000-0000-0000-000000000001','Демо эмитент','demo_issuer','Эмитент RWA','Демонстрационный профиль эмитента для локальной курсовой среды.','Россия') ON CONFLICT(user_id) DO NOTHING;
INSERT INTO user_profile_privacy(user_id) VALUES('00000000-0000-0000-0000-000000000001') ON CONFLICT(user_id) DO NOTHING;
INSERT INTO account_balances(user_id,available_cash) VALUES('00000000-0000-0000-0000-000000000001',0) ON CONFLICT(user_id) DO NOTHING;
INSERT INTO kyc_cases(id,user_id,account_type,status,provider_reference,country_code,reviewed_at)
VALUES('00000000-0000-4000-8000-000000000001','00000000-0000-0000-0000-000000000001','entity','verified','COURSEWORK-SEED','RU',now())
ON CONFLICT(id) DO NOTHING;

INSERT INTO assets(id,issuer_user_id,category_code,title,ticker,collateral_summary,spv_structure,jurisdiction,custodian,token_price,total_supply,target_amount,term_label,liquidity_label,status)
VALUES
 ('10000000-0000-4000-8000-000000000001','00000000-0000-0000-0000-000000000001','bonds','Волга Энерго — облигационный выпуск','VLGA28','Демонстрационный выпуск корпоративных облигаций.','ООО Волга Энерго SPV','Россия','Национальный расчётный депозитарий',100,5000,500000,'24 месяца','Внутренний вторичный рынок','active'),
 ('10000000-0000-4000-8000-000000000002','00000000-0000-0000-0000-000000000001','equities','Global Tech Leaders','tTECH','Демонстрационная корзина долей технологических компаний.','Tech Leaders SPV','Сингапур','Prime Custody',125,4000,500000,'Открытый фонд','Внутренний вторичный рынок','active'),
 ('10000000-0000-4000-8000-000000000003','00000000-0000-0000-0000-000000000001','private_equity','Tier III Data Centers','DCSP','Доля в демонстрационном портфеле центров обработки данных.','Data Centers Growth SPV','ОАЭ','Institutional Vault',250,2000,500000,'48 месяцев','Внутренний вторичный рынок','active'),
 ('10000000-0000-4000-8000-000000000004','00000000-0000-0000-0000-000000000001','business_debt','ТрансЛогистика — факторинг пул','TRLN26','Демонстрационный пул краткосрочной дебиторской задолженности.','Trans Logistics SPV','Казахстан','AIFC Custodian',50,10000,500000,'120 дней','Внутренний вторичный рынок','active'),
 ('10000000-0000-4000-8000-000000000005','00000000-0000-0000-0000-000000000001','real_estate','Терминал Север-М','SEVR','Демонстрационная доля логистического терминала класса A.','Sever-M Property SPV','Россия','Octaureum Demo Custody',250,2000,500000,'36 месяцев','Внутренний вторичный рынок','active'),
 ('10000000-0000-4000-8000-000000000006','00000000-0000-0000-0000-000000000001','movable_assets','Парк спецтехники Caterpillar','CATP','Демонстрационный парк карьерной спецтехники.','Mining Equipment SPV','Казахстан','AIFC Custodian',100,5000,500000,'30 месяцев','Внутренний вторичный рынок','active'),
 ('10000000-0000-4000-8000-000000000007','00000000-0000-0000-0000-000000000001','precious_metals','Резервный пул серебра 999','XAGZ','Демонстрационный пул физического серебра в хранилище.','Silver Reserve SPV','Швейцария','Secure Vault AG',100,5000,500000,'Бессрочно','Внутренний вторичный рынок','active')
ON CONFLICT(id) DO NOTHING;

INSERT INTO asset_bond_details(asset_id,coupon_rate,maturity_date,seniority) VALUES('10000000-0000-4000-8000-000000000001',17.5,'2028-12-31','senior') ON CONFLICT(asset_id) DO NOTHING;
INSERT INTO asset_equity_details(asset_id,share_class,exchange_ticker,custody_reference) VALUES('10000000-0000-4000-8000-000000000002','ordinary','NASDAQ: TECH','COURSEWORK-DEMO') ON CONFLICT(asset_id) DO NOTHING;
INSERT INTO asset_private_equity_details(asset_id,company_name,funding_round,valuation) VALUES('10000000-0000-4000-8000-000000000003','Tier III Data Centers','growth',500000) ON CONFLICT(asset_id) DO NOTHING;
INSERT INTO asset_business_debt_details(asset_id,borrower,annual_rate,maturity_date) VALUES('10000000-0000-4000-8000-000000000004','ТрансЛогистика',19.8,'2027-03-31') ON CONFLICT(asset_id) DO NOTHING;
INSERT INTO asset_real_estate_details(asset_id,registry_id,property_type,area_sqm) VALUES('10000000-0000-4000-8000-000000000005','50:21:0040112:1940','logistics',25000) ON CONFLICT(asset_id) DO NOTHING;
INSERT INTO asset_movable_details(asset_id,asset_type,serial_registry,insurance_reference) VALUES('10000000-0000-4000-8000-000000000006','mining equipment','MP-4410','COURSEWORK-DEMO') ON CONFLICT(asset_id) DO NOTHING;
INSERT INTO asset_precious_metal_details(asset_id,metal,purity,weight_grams,vault) VALUES('10000000-0000-4000-8000-000000000007','silver',0.999,250000,'Secure Vault AG') ON CONFLICT(asset_id) DO NOTHING;
