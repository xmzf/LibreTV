async function searchByAPIAndKeyWord(apiId, query) {
    try {
        let apiUrl, apiName, apiBaseUrl;
        const customApiIndex = apiId.startsWith('custom_') ? apiId.replace('custom_', '') : null;
        const customApiInfo = customApiIndex ? getCustomApiInfo(customApiIndex) : null;

        const buildProxiedUrl = async (url) => {
            const encodedProxyUrl = PROXY_URL + encodeURIComponent(url);
            return window.ProxyAuth?.addAuthToProxyUrl
                ? window.ProxyAuth.addAuthToProxyUrl(encodedProxyUrl)
                : encodedProxyUrl;
        };

        const fetchJsonWithTimeout = async (url, timeout = 15000) => {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), timeout);

            try {
                const response = await fetch(url, {
                    headers: API_CONFIG.search.headers,
                    signal: controller.signal
                });

                if (!response.ok) {
                    return null;
                }

                return response.json();
            } finally {
                clearTimeout(timeoutId);
            }
        };

        const mapResultList = (list) => list.map(item => ({
            ...item,
            source_name: apiName,
            source_code: apiId,
            api_url: customApiInfo?.url
        }));
        
        // 处理自定义API
        if (customApiIndex) {
            if (!customApiInfo) return [];
            
            apiBaseUrl = customApiInfo.url;
            apiUrl = apiBaseUrl + API_CONFIG.search.path + encodeURIComponent(query);
            apiName = customApiInfo.name;
        } else {
            // 内置API
            if (!API_SITES[apiId]) return [];
            apiBaseUrl = API_SITES[apiId].api;
            apiUrl = apiBaseUrl + API_CONFIG.search.path + encodeURIComponent(query);
            apiName = API_SITES[apiId].name;
        }
        
        // 添加鉴权参数到代理URL
        const proxiedUrl = await buildProxiedUrl(apiUrl);
        const data = await fetchJsonWithTimeout(proxiedUrl);

        if (!data) {
            return [];
        }

        if (!data || !data.list || !Array.isArray(data.list) || data.list.length === 0) {
            return [];
        }
        
        // 处理第一页结果
        const results = mapResultList(data.list);
        
        // 获取总页数
        const pageCount = data.pagecount || 1;
        // 确定需要获取的额外页数 (最多获取maxPages页)
        const pagesToFetch = Math.min(pageCount - 1, API_CONFIG.search.maxPages - 1);
        
        // 如果有额外页数，获取更多页的结果
        if (pagesToFetch > 0) {
            const additionalPagePromises = [];
            
            for (let page = 2; page <= pagesToFetch + 1; page++) {
                // 构建分页URL
                const pageUrl = apiBaseUrl + API_CONFIG.search.pagePath
                    .replace('{query}', encodeURIComponent(query))
                    .replace('{page}', page);
                
                // 创建获取额外页的Promise
                const pagePromise = (async () => {
                    try {
                        // 添加鉴权参数到代理URL
                        const proxiedPageUrl = await buildProxiedUrl(pageUrl);
                        const pageData = await fetchJsonWithTimeout(proxiedPageUrl);
                        
                        if (!pageData || !pageData.list || !Array.isArray(pageData.list)) return [];
                        
                        // 处理当前页结果
                        return mapResultList(pageData.list);
                    } catch (error) {
                        console.warn(`API ${apiId} 第${page}页搜索失败:`, error);
                        return [];
                    }
                })();
                
                additionalPagePromises.push(pagePromise);
            }
            
            // 等待所有额外页的结果
            const additionalResults = await Promise.all(additionalPagePromises);
            
            // 合并所有页的结果
            additionalResults.forEach(pageResults => {
                if (pageResults.length > 0) {
                    results.push(...pageResults);
                }
            });
        }
        
        return results;
    } catch (error) {
        console.warn(`API ${apiId} 搜索失败:`, error);
        return [];
    }
}
