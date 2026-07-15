import { ChangeEvent, DragEvent, FormEvent, useEffect, useState } from 'react';
import { createClient, Session, User } from '@supabase/supabase-js';
import ChargerMap from './ChargerMap';

type Mode = 'login' | 'signup' | 'reset';
type Page = 'home' | 'board' | 'dashboard' | 'charger-locations' | 'mypage';
type View = 'auth' | 'app';
type SearchType = 'title' | 'author';
type BoardView = 'list' | 'write' | 'detail';
type PostAttachment = {
  id: number;
  post_id: number;
  file_name: string;
  file_path: string;
  created_at: string;
};

type Post = {
  id: number;
  user_id: string;
  title: string;
  content: string;
  author_name: string;
  password_hash: string | null;
  is_secret: boolean;
  like_count: number;
  view_count: number;
  created_at: string;
  updated_at: string;
  attachments?: PostAttachment[];
};

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;
const geminiApiKey = (import.meta.env.VITE_GEMINI_API_KEY as string | undefined)?.trim() ?? '';
const fallbackSiteUrl = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3001';
const siteUrl = (import.meta.env.VITE_SITE_URL as string | undefined)?.trim() || fallbackSiteUrl;

const supabase = createClient(supabaseUrl, supabaseAnonKey);

const hashPassword = async (password: string) => {
  const encoder = new TextEncoder();
  const data = encoder.encode(password);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
};

const BOARD_STORAGE_KEY = 'board-posts-demo-v1';
const NAV_ITEMS: Array<{ page: Page; label: string }> = [
  { page: 'home', label: '홈' },
  { page: 'board', label: '게시판' },
  { page: 'dashboard', label: '대시보드' },
  { page: 'charger-locations', label: '전국전동휠체어급속충전기 위치' },
  { page: 'mypage', label: '마이 페이지' },
];
const DEMO_USER = {
  id: 'demo-user',
  aud: 'authenticated',
  app_metadata: {},
  user_metadata: { display_name: '데모 사용자' },
  created_at: new Date(0).toISOString(),
  email: 'demo@example.com',
} as User;

const getStoredPosts = (): Post[] => {
  if (typeof window === 'undefined') {
    return [];
  }

  try {
    const storedValue = window.localStorage.getItem(BOARD_STORAGE_KEY);
    if (!storedValue) {
      return [];
    }

    const parsed = JSON.parse(storedValue);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const saveStoredPosts = (nextPosts: Post[]) => {
  if (typeof window === 'undefined') {
    return;
  }

  try {
    window.localStorage.setItem(BOARD_STORAGE_KEY, JSON.stringify(nextPosts));
  } catch {
    // ignore storage errors
  }
};

function App() {
  const [mode, setMode] = useState<Mode>('login');
  const [view, setView] = useState<View>('auth');
  const [page, setPage] = useState<Page>('home');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [demoMode, setDemoMode] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [selectedFileName, setSelectedFileName] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [answer, setAnswer] = useState('질문을 입력하고 파일을 첨부한 뒤 질문하기 버튼을 눌러 보세요.');
  const [boardTitle, setBoardTitle] = useState('');
  const [boardContent, setBoardContent] = useState('');
  const [boardPassword, setBoardPassword] = useState('');
  const [boardIsSecret, setBoardIsSecret] = useState(false);
  const [boardFiles, setBoardFiles] = useState<File[]>([]);
  const [posts, setPosts] = useState<Post[]>([]);
  const [displayName, setDisplayName] = useState('');
  const [likedPostIds, setLikedPostIds] = useState<number[]>([]);
  const [editingPostId, setEditingPostId] = useState<number | null>(null);
  const [selectedPostId, setSelectedPostId] = useState<number | null>(null);
  const [boardView, setBoardView] = useState<BoardView>('list');
  const [detailMode, setDetailMode] = useState<'view' | 'edit'>('view');
  const [searchType, setSearchType] = useState<SearchType>('title');
  const [searchText, setSearchText] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [myPageSearch, setMyPageSearch] = useState('');
  const [myPageCurrentPage, setMyPageCurrentPage] = useState(1);
  const pageSize = 10;
  const myPageSize = 5;

  useEffect(() => {
    const loadUserData = async (currentUser: User | null) => {
      if (!currentUser) {
        return;
      }

      const { data: profileData, error: profileError } = await supabase
        .from('profiles')
        .select('display_name')
        .eq('id', currentUser.id)
        .single();

      if (!profileError && profileData) {
        setDisplayName(profileData.display_name ?? '');
      }

      const { data: likeData } = await supabase
        .from('post_likes')
        .select('post_id')
        .eq('user_id', currentUser.id);
      setLikedPostIds(likeData?.map((like) => Number(like.post_id)) ?? []);

      await loadPosts();
    };

    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setUser(session?.user ?? null);
      if (session?.user) {
        void loadUserData(session.user);
      }
    });

    const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
      setUser(session?.user ?? null);
      if (session?.user) {
        void loadUserData(session.user);
        setView('app');
      } else {
        setView('auth');
      }
    });

    return () => authListener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchText, searchType]);

  useEffect(() => {
    setMyPageCurrentPage(1);
  }, [myPageSearch]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setLoading(true);
    setMessage('');

    try {
      if (mode === 'signup') {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: siteUrl,
          },
        });

        if (error) throw error;

        setSession(data.session);
        setUser(data.user);
        setView('app');

        if (data.session) {
          setMessage('회원가입이 완료되었습니다. 바로 로그인되었습니다.');
        } else if (data.user) {
          setMessage(`인증 메일을 보냈습니다. 메일함에서 인증을 완료해 주세요. 확인 링크는 ${siteUrl}에서 처리됩니다.`);
        } else {
          setMessage('회원가입 요청이 처리되지 않았습니다. 다시 시도해 주세요.');
        }
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        setSession(data.session);
        setUser(data.user);
        setView('app');
        setMessage('로그인되었습니다.');
      }
    } catch (error) {
      if (error instanceof Error) {
        setMessage(error.message);
      } else {
        setMessage('처리 중 오류가 발생했습니다.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    if (demoMode) {
      setDemoMode(false);
      setSession(null);
      setUser(null);
      setLikedPostIds([]);
      setView('auth');
      setPage('home');
      setMessage('데모 모드를 종료했습니다.');
      return;
    }

    setLoading(true);
    const { error } = await supabase.auth.signOut();
    if (error) {
      setMessage(error.message);
    } else {
      setMessage('로그아웃되었습니다.');
      setSession(null);
      setUser(null);
      setLikedPostIds([]);
      setView('auth');
    }
    setLoading(false);
  };

  const handleResendVerification = async () => {
    if (!email) {
      setMessage('이메일을 먼저 입력해 주세요.');
      return;
    }

    setLoading(true);
    setMessage('');

    const { error } = await supabase.auth.resend({
      type: 'signup',
      email,
    });

    if (error) {
      setMessage(error.message);
    } else {
      setMessage('인증 메일을 다시 보냈습니다. 메일함을 확인해 주세요.');
    }

    setLoading(false);
  };

  const needsVerification = Boolean(!demoMode && user && !user.email_confirmed_at);
  const canAccessApp = Boolean(user || email || demoMode);

  const enterDemoMode = () => {
    setDemoMode(true);
    setUser(DEMO_USER);
    setDisplayName('데모 사용자');
    setPosts(getStoredPosts());
    setView('app');
    setPage('board');
    setMessage('데모 모드로 게시판을 확인합니다.');
  };

  const handleResetPassword = async (event: FormEvent) => {
    event.preventDefault();
    setLoading(true);
    setMessage('');

    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${siteUrl}/reset-password`,
    });

    if (error) {
      setMessage(error.message);
    } else {
      setMessage('비밀번호 재설정 메일을 보냈습니다. 메일함을 확인해 주세요.');
    }

    setLoading(false);
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      setSelectedFileName(file.name);
      setMessage(`${file.name} 파일이 첨부되었습니다.`);
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    const file = event.dataTransfer.files?.[0];
    if (file) {
      setSelectedFileName(file.name);
      setMessage(`${file.name} 파일이 첨부되었습니다.`);
    }
  };

  const handleAskQuestion = async (event: FormEvent) => {
    event.preventDefault();
    if (!prompt.trim()) {
      setMessage('질문 내용을 입력해 주세요.');
      return;
    }

    if (!geminiApiKey) {
      const fallbackReply = `질문 "${prompt}"에 대한 데모 답변입니다. 실제 Gemini 응답을 보려면 .env에 VITE_GEMINI_API_KEY를 설정해 주세요.`;
      setAnswer(fallbackReply);
      setMessage('Gemini API 키가 없어 데모 응답으로 대체했습니다.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setMessage('AI 답변을 생성 중입니다...');

    try {
      const fileHint = selectedFileName ? ` 첨부 파일: ${selectedFileName}` : '';
      const requestBody = {
        contents: [
          {
            parts: [
              { text: `당신은 친절한 AI 어시스턴트입니다. 다음 질문에 한국어로 답변해 주세요.\n질문: ${prompt}${fileHint}` },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.7,
          topP: 0.9,
          maxOutputTokens: 600,
        },
      };

      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent?key=${geminiApiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(requestBody),
        },
      );

      if (!response.ok) {
        const errorText = await response.text();
        const fallbackReply = `Gemini 요청이 실패했습니다. (${errorText}) 실제 응답을 보려면 API 키를 확인해 주세요.`;
        setAnswer(fallbackReply);
        setMessage('Gemini 요청이 실패해 데모 메시지로 대체했습니다.');
        return;
      }

      const data = await response.json();
      const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text ?? '응답을 받지 못했습니다.';
      setAnswer(reply);
      setMessage('AI 답변을 받았습니다.');
    } catch (error) {
      if (error instanceof Error) {
        setMessage(error.message);
      } else {
        setMessage('AI 요청 중 오류가 발생했습니다.');
      }
    } finally {
      setLoading(false);
    }
  };

  const loadPosts = async () => {
    const fallbackToStoredPosts = () => {
      const storedPosts = getStoredPosts();
      setPosts(storedPosts);
      return storedPosts;
    };

    try {
      const { data, error } = await supabase
        .from('posts')
        .select('id, user_id, title, content, author_name, password_hash, is_secret, like_count, view_count, created_at, updated_at')
        .order('created_at', { ascending: false });

      if (error || !data) {
        return fallbackToStoredPosts();
      }

      const { data: attachmentData, error: attachmentError } = await supabase
        .from('post_files')
        .select('id, post_id, file_name, file_path, created_at')
        .order('created_at', { ascending: true });

      const attachmentsByPost = new Map<number, PostAttachment[]>();

      if (!attachmentError && attachmentData) {
        for (const attachment of attachmentData as PostAttachment[]) {
          const existing = attachmentsByPost.get(attachment.post_id) ?? [];
          existing.push(attachment);
          attachmentsByPost.set(attachment.post_id, existing);
        }
      }

      const postsWithAttachments = (data as Post[]).map((post) => ({
        ...post,
        attachments: attachmentsByPost.get(post.id) ?? [],
      }));

      setPosts(postsWithAttachments);
      saveStoredPosts(postsWithAttachments);
      return postsWithAttachments;
    } catch {
      return fallbackToStoredPosts();
    }
  };

  const handleBoardFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    if (files.length > 0) {
      setBoardFiles(files);
      setMessage(`${files.length}개 파일이 첨부되었습니다.`);
    } else {
      setBoardFiles([]);
    }
  };

  const resetBoardForm = () => {
    setBoardTitle('');
    setBoardContent('');
    setBoardPassword('');
    setBoardIsSecret(false);
    setBoardFiles([]);
    setEditingPostId(null);
    setDetailMode('view');
    setSelectedPostId(null);
    setBoardView('list');
  };

  const handleCreatePost = async (event: FormEvent) => {
    event.preventDefault();
    if (!boardTitle.trim() || !boardContent.trim()) {
      setMessage('제목과 내용을 모두 입력해 주세요.');
      return;
    }

    if (!user) {
      setMessage('로그인이 필요합니다.');
      return;
    }

    if (!boardPassword.trim()) {
      setMessage('수정/삭제에 사용할 비밀번호를 입력해 주세요.');
      return;
    }

    setLoading(true);
    setMessage('');
    const passwordHash = await hashPassword(boardPassword.trim());

    try {
      if (demoMode) {
        throw new Error('데모 모드에서는 로컬 저장소를 사용합니다.');
      }

      if (editingPostId) {
        const targetPost = posts.find((post) => post.id === editingPostId);
        if (!targetPost) {
          setMessage('수정할 게시글을 찾지 못했습니다.');
          setLoading(false);
          return;
        }

        if (targetPost.user_id !== user.id) {
          setMessage('본인이 작성한 글만 수정할 수 있습니다.');
          setLoading(false);
          return;
        }

        const enteredHash = await hashPassword(boardPassword.trim());
        if (targetPost.password_hash && enteredHash !== targetPost.password_hash) {
          setMessage('비밀번호가 올바르지 않습니다.');
          setLoading(false);
          return;
        }

        const { error } = await supabase
          .from('posts')
          .update({
            title: boardTitle.trim(),
            content: boardContent.trim(),
            password_hash: targetPost.password_hash ?? passwordHash,
            is_secret: boardIsSecret,
            updated_at: new Date().toISOString(),
          })
          .eq('id', editingPostId)
          .eq('user_id', user.id);

        if (error) {
          throw error;
        }
      } else {
        const { data: insertedPostData, error: insertError } = await supabase
          .from('posts')
          .insert({
            user_id: user.id,
            author_name: displayName.trim() || user.email?.split('@')[0] || '사용자',
            title: boardTitle.trim(),
            content: boardContent.trim(),
            password_hash: passwordHash,
            is_secret: boardIsSecret,
            like_count: 0,
            view_count: 0,
          })
          .select('id')
          .single();

        if (insertError || !insertedPostData) {
          throw insertError ?? new Error('게시글을 저장하지 못했습니다.');
        }

        for (const file of boardFiles) {
          const filePath = `${user.id}/board/${Date.now()}-${file.name}`;
          const { error: uploadError } = await supabase.storage.from('board-files').upload(filePath, file, {
            upsert: true,
          });

          if (uploadError) {
            throw uploadError;
          }

          const { data } = supabase.storage.from('board-files').getPublicUrl(filePath);
          const { error: attachmentError } = await supabase.from('post_files').insert({
            post_id: insertedPostData.id,
            file_name: file.name,
            file_path: data.publicUrl,
          });

          if (attachmentError) {
            throw attachmentError;
          }
        }
      }

      if (editingPostId) {
        for (const file of boardFiles) {
          const filePath = `${user.id}/board/${Date.now()}-${file.name}`;
          const { error: uploadError } = await supabase.storage.from('board-files').upload(filePath, file, {
            upsert: true,
          });

          if (uploadError) {
            throw uploadError;
          }

          const { data } = supabase.storage.from('board-files').getPublicUrl(filePath);
          const { error: attachmentError } = await supabase.from('post_files').insert({
            post_id: editingPostId,
            file_name: file.name,
            file_path: data.publicUrl,
          });

          if (attachmentError) {
            throw attachmentError;
          }
        }
      }

      await loadPosts();
      resetBoardForm();
      setMessage(editingPostId ? '게시글이 수정되었습니다.' : '게시글이 등록되었습니다.');
    } catch (error) {
      if (editingPostId) {
        const updatedPosts = posts.map((post) => {
          if (post.id !== editingPostId) {
            return post;
          }

          return {
            ...post,
            title: boardTitle.trim(),
            content: boardContent.trim(),
            password_hash: post.password_hash ?? passwordHash,
            is_secret: boardIsSecret,
            updated_at: new Date().toISOString(),
          };
        });

        setPosts(updatedPosts);
        saveStoredPosts(updatedPosts);
        resetBoardForm();
        setMessage('게시글이 로컬에 수정되었습니다.');
      } else {
        const nextPostId = Math.max(0, ...posts.map((post) => post.id)) + 1;
        const createdPost: Post = {
          id: nextPostId,
          user_id: user.id,
          title: boardTitle.trim(),
          content: boardContent.trim(),
          author_name: displayName.trim() || user.email?.split('@')[0] || '사용자',
          password_hash: passwordHash,
          is_secret: boardIsSecret,
          like_count: 0,
          view_count: 0,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          attachments: boardFiles.map((file, index) => ({
            id: nextPostId * 100 + index + 1,
            post_id: nextPostId,
            file_name: file.name,
            file_path: '',
            created_at: new Date().toISOString(),
          })),
        };

        const nextPosts = [createdPost, ...posts];
        setPosts(nextPosts);
        saveStoredPosts(nextPosts);
        resetBoardForm();
        setMessage('게시글이 로컬에 등록되었습니다.');
      }

      if (error instanceof Error) {
        setMessage((prev) => prev || error.message);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleOpenPost = async (post: Post) => {
    const nextViewCount = (post.view_count ?? 0) + 1;
    const updateViewCount = (viewCount: number) => {
      const nextPosts = posts.map((item) => (
        item.id === post.id ? { ...item, view_count: viewCount } : item
      ));
      setPosts(nextPosts);
      saveStoredPosts(nextPosts);
    };

    updateViewCount(nextViewCount);
    setSelectedPostId(post.id);
    setBoardView('detail');
    setDetailMode('view');
    setBoardTitle(post.title);
    setBoardContent(post.content);
    setBoardPassword('');
    setBoardIsSecret(post.is_secret);
    setBoardFiles([]);
    setEditingPostId(null);

    if (!demoMode) {
      const { data, error } = await supabase.rpc('increment_post_view_count', {
        target_post_id: post.id,
      });

      if (!error && typeof data === 'number') {
        updateViewCount(data);
      }
    }
  };

  const handleStartEdit = (post: Post) => {
    setEditingPostId(post.id);
    setSelectedPostId(post.id);
    setDetailMode('edit');
    setBoardTitle(post.title);
    setBoardContent(post.content);
    setBoardPassword('');
    setBoardIsSecret(post.is_secret);
    setBoardFiles([]);
  };

  const handleCancelEdit = () => {
    setEditingPostId(null);
    setDetailMode('view');
    setBoardTitle('');
    setBoardContent('');
    setBoardPassword('');
    setBoardIsSecret(false);
    setBoardFiles([]);
  };

  const handleDeletePost = async (postId: number) => {
    if (!user) {
      setMessage('로그인이 필요합니다.');
      return;
    }

    const targetPost = posts.find((post) => post.id === postId);
    if (!targetPost) {
      setMessage('삭제할 게시글을 찾지 못했습니다.');
      return;
    }

    if (targetPost.user_id !== user.id) {
      setMessage('본인이 작성한 글만 삭제할 수 있습니다.');
      return;
    }

    const enteredPassword = window.prompt('삭제하려면 게시글 비밀번호를 입력하세요.');
    if (enteredPassword === null) {
      return;
    }

    const enteredHash = await hashPassword(enteredPassword.trim());
    if (targetPost.password_hash && enteredHash !== targetPost.password_hash) {
      setMessage('비밀번호가 올바르지 않습니다.');
      return;
    }

    setLoading(true);

    try {
      const { error } = await supabase.from('posts').delete().eq('id', postId).eq('user_id', user.id);
      if (error) {
        throw error;
      }

      await loadPosts();
      if (selectedPostId === postId) {
        setSelectedPostId(null);
        setBoardView('list');
      }
      setMessage('게시글이 삭제되었습니다.');
    } catch (error) {
      const nextPosts = posts.filter((post) => post.id !== postId);
      setPosts(nextPosts);
      saveStoredPosts(nextPosts);
      if (selectedPostId === postId) {
        setSelectedPostId(null);
        setBoardView('list');
      }
      setMessage('게시글이 로컬에서 삭제되었습니다.');
      if (error instanceof Error) {
        setMessage((prev) => prev || error.message);
      }
    } finally {
      setLoading(false);
    }
  };

  const visiblePosts = posts.filter((post) => {
    if (!post.is_secret) {
      return true;
    }

    return user?.id === post.user_id;
  });

  const filteredPosts = visiblePosts.filter((post) => {
    const keyword = searchText.trim().toLowerCase();
    if (!keyword) {
      return true;
    }

    if (searchType === 'author') {
      return (post.author_name ?? '').toLowerCase().includes(keyword);
    }

    return post.title.toLowerCase().includes(keyword);
  });

  const totalPages = Math.max(1, Math.ceil(filteredPosts.length / pageSize));
  const startPage = Math.max(1, Math.min(currentPage - 2, totalPages - 4));
  const endPage = Math.min(totalPages, startPage + 4);
  const pageRange = Array.from({ length: endPage - startPage + 1 }, (_, index) => startPage + index);
  const paginatedPosts = filteredPosts.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const myPosts = posts.filter((post) => post.user_id === user?.id);
  const mySecretPosts = myPosts.filter((post) => post.is_secret);
  const myFilteredSecretPosts = mySecretPosts.filter((post) => (
    post.title.toLowerCase().includes(myPageSearch.trim().toLowerCase())
  ));
  const myPageTotalPages = Math.max(1, Math.ceil(myFilteredSecretPosts.length / myPageSize));
  const safeMyPageCurrentPage = Math.min(myPageCurrentPage, myPageTotalPages);
  const myPageGroupStart = Math.floor((safeMyPageCurrentPage - 1) / 5) * 5 + 1;
  const myPageGroupEnd = Math.min(myPageGroupStart + 4, myPageTotalPages);
  const myPageRange = Array.from(
    { length: myPageGroupEnd - myPageGroupStart + 1 },
    (_, index) => myPageGroupStart + index,
  );
  const myPaginatedSecretPosts = myFilteredSecretPosts.slice(
    (safeMyPageCurrentPage - 1) * myPageSize,
    safeMyPageCurrentPage * myPageSize,
  );
  const currentMonth = new Date();
  const thisMonthPostCount = myPosts.filter((post) => {
    const createdAt = new Date(post.created_at);
    return createdAt.getFullYear() === currentMonth.getFullYear()
      && createdAt.getMonth() === currentMonth.getMonth();
  }).length;

  const renderAppContent = () => {
    if (page === 'board') {
      const selectedPost = posts.find((post) => post.id === selectedPostId) ?? null;

      if (boardView === 'write') {
        return (
          <div className="board-layout">
            <section className="board-card">
              <div className="board-header">
                <h2>{editingPostId ? '게시글 수정' : '글쓰기'}</h2>
                <button type="button" className="secondary-button" onClick={() => setBoardView('list')}>
                  목록으로
                </button>
              </div>
              <form onSubmit={handleCreatePost} className="board-form">
                <input value={boardTitle} onChange={(event) => setBoardTitle(event.target.value)} placeholder="제목" />
                <input type="password" value={boardPassword} onChange={(event) => setBoardPassword(event.target.value)} placeholder="게시글 비밀번호" />
                <textarea value={boardContent} onChange={(event) => setBoardContent(event.target.value)} rows={6} placeholder="내용을 입력해 주세요" />
                <label className="checkbox-row">
                  <input type="checkbox" checked={boardIsSecret} onChange={(event) => setBoardIsSecret(event.target.checked)} />
                  <span>비밀글로 작성</span>
                </label>
                <label className="file-row">
                  <span>{boardFiles.length > 0 ? `${boardFiles.length}개 파일 선택됨` : '여러 파일 업로드 가능'}</span>
                  <input type="file" multiple onChange={handleBoardFileChange} />
                </label>
                <div className="board-actions">
                  <button type="submit" disabled={loading}>{editingPostId ? '수정 저장' : '등록하기'}</button>
                  <button type="button" className="secondary-button" onClick={() => (editingPostId ? setBoardView('detail') : setBoardView('list'))}>
                    취소
                  </button>
                </div>
              </form>
            </section>
          </div>
        );
      }

      if (boardView === 'detail' && selectedPost) {
        return (
          <div className="board-layout">
            <section className="board-card">
              <div className="board-header">
                <h2>게시글 상세</h2>
                <button type="button" className="secondary-button" onClick={() => setBoardView('list')}>
                  목록으로
                </button>
              </div>
              {detailMode === 'view' ? (
                <>
                  <div className="detail-card">
                    <h3>{selectedPost.title}</h3>
                    <p>{selectedPost.content}</p>
                    <div className="post-meta-row">
                      <span>작성자: {selectedPost.author_name}</span>
                      <span>좋아요: {selectedPost.like_count}</span>
                      <span>조회수: {selectedPost.view_count ?? 0}</span>
                    </div>
                    <div className="post-meta-row">
                      <span>{selectedPost.is_secret ? '비밀글' : '공개글'}</span>
                      <span>{new Date(selectedPost.created_at).toLocaleString()}</span>
                    </div>
                    {selectedPost.attachments && selectedPost.attachments.length > 0 ? (
                      <div className="attachment-list">
                        <strong>첨부파일</strong>
                        {selectedPost.attachments.map((attachment) => (
                          attachment.file_path ? (
                            <a key={attachment.id} href={attachment.file_path} target="_blank" rel="noreferrer" className="attachment-link">
                              {attachment.file_name}
                            </a>
                          ) : (
                            <span key={attachment.id} className="attachment-link">
                              {attachment.file_name}
                            </span>
                          )
                        ))}
                      </div>
                    ) : null}
                  </div>
                  {user?.id === selectedPost.user_id ? (
                    <div className="board-actions">
                      <button type="button" onClick={() => handleStartEdit(selectedPost)}>수정</button>
                      <button type="button" className="secondary-button" onClick={() => handleDeletePost(selectedPost.id)}>삭제</button>
                    </div>
                  ) : null}
                </>
              ) : (
                <form onSubmit={handleCreatePost} className="board-form">
                  <input value={boardTitle} onChange={(event) => setBoardTitle(event.target.value)} placeholder="제목" />
                  <input type="password" value={boardPassword} onChange={(event) => setBoardPassword(event.target.value)} placeholder="게시글 비밀번호" />
                  <textarea value={boardContent} onChange={(event) => setBoardContent(event.target.value)} rows={6} placeholder="내용을 입력해 주세요" />
                  <label className="checkbox-row">
                    <input type="checkbox" checked={boardIsSecret} onChange={(event) => setBoardIsSecret(event.target.checked)} />
                    <span>비밀글로 작성</span>
                  </label>
                  <label className="file-row">
                    <span>{boardFiles.length > 0 ? `${boardFiles.length}개 파일 선택됨` : '여러 파일 업로드 가능'}</span>
                    <input type="file" multiple onChange={handleBoardFileChange} />
                  </label>
                  <div className="board-actions">
                    <button type="submit" disabled={loading}>수정 저장</button>
                    <button type="button" className="secondary-button" onClick={handleCancelEdit}>취소</button>
                  </div>
                </form>
              )}
            </section>
          </div>
        );
      }

      return (
        <div className="board-layout">
          <section className="board-card">
            <div className="board-header">
              <h2>게시판</h2>
              <button type="button" onClick={() => { setBoardView('write'); setEditingPostId(null); setDetailMode('view'); setBoardTitle(''); setBoardContent(''); setBoardPassword(''); setBoardIsSecret(false); setBoardFiles([]); }}>
                글쓰기
              </button>
            </div>
            <div className="board-toolbar">
              <select value={searchType} onChange={(event) => setSearchType(event.target.value as SearchType)}>
                <option value="title">제목</option>
                <option value="author">작성자</option>
              </select>
              <input value={searchText} onChange={(event) => setSearchText(event.target.value)} placeholder={searchType === 'title' ? '제목 검색' : '작성자 검색'} />
            </div>
            <div className="post-list">
              {filteredPosts.length === 0 ? (
                <p className="empty-state">검색 결과가 없습니다.</p>
              ) : (
                paginatedPosts.map((post, index) => (
                  <article key={post.id} className="post-item">
                    <div className="post-top-row">
                      <h4>{(currentPage - 1) * pageSize + index + 1}. {post.title}</h4>
                      <span className="post-badge">{post.is_secret ? '비밀글' : '공개'}</span>
                    </div>
                    <p>{post.content}</p>
                    <div className="post-meta-row">
                      <span>작성자: {post.author_name}</span>
                      <span>좋아요: {post.like_count}</span>
                      <span>조회수: {post.view_count ?? 0}</span>
                    </div>
                    <div className="board-actions">
                      <button type="button" onClick={() => handleOpenPost(post)}>상세보기</button>
                    </div>
                  </article>
                ))
              )}
            </div>
            <div className="pagination">
              <button type="button" onClick={() => setCurrentPage(1)} disabled={currentPage === 1}>««</button>
              <button type="button" onClick={() => setCurrentPage((value) => Math.max(1, value - 1))} disabled={currentPage === 1}>이전</button>
              {pageRange.map((pageNumber) => (
                <button key={pageNumber} type="button" className={pageNumber === currentPage ? 'page-button active' : 'page-button'} onClick={() => setCurrentPage(pageNumber)}>
                  {pageNumber}
                </button>
              ))}
              <button type="button" onClick={() => setCurrentPage((value) => Math.min(totalPages, value + 1))} disabled={currentPage === totalPages}>다음</button>
              <button type="button" onClick={() => setCurrentPage(totalPages)} disabled={currentPage === totalPages}>»»</button>
            </div>
          </section>
        </div>
      );
    }

    if (page === 'dashboard') {
      return (
        <div className="dashboard-grid">
          <section className="dashboard-card">
            <h2>대시보드</h2>
            <p>오늘의 활동 요약</p>
            <div className="stat-grid">
              <div className="stat-box">
                <strong>{posts.length}</strong>
                <span>게시글 수</span>
              </div>
              <div className="stat-box">
                <strong>{visiblePosts.filter((post) => post.user_id === user?.id).length}</strong>
                <span>내 게시글</span>
              </div>
              <div className="stat-box">
                <strong>{visiblePosts.filter((post) => post.is_secret).length}</strong>
                <span>비밀글 수</span>
              </div>
            </div>
          </section>
          <section className="dashboard-card">
            <h3>최근 활동</h3>
            <ul className="activity-list">
              <li>홈에서 새로운 질문을 등록했습니다.</li>
              <li>게시판에 새 글을 작성했습니다.</li>
              <li>마이페이지에서 프로필을 업데이트했습니다.</li>
            </ul>
          </section>
        </div>
      );
    }

    if (page === 'charger-locations') {
      return <ChargerMap />;
    }

    if (page === 'mypage') {
      return (
        <div className="mypage-dashboard">
          <section className="mypage-kpi-section" aria-label="나의 활동 요약">
            <article className="mypage-kpi-card">
              <span>좋아요</span>
              <strong>{likedPostIds.length.toLocaleString()}<small>건</small></strong>
            </article>
            <article className="mypage-kpi-card">
              <span>비밀글</span>
              <strong>{mySecretPosts.length.toLocaleString()}<small>건</small></strong>
            </article>
            <article className="mypage-kpi-card">
              <span>게시글</span>
              <strong>{myPosts.length.toLocaleString()}<small>건</small></strong>
            </article>
            <article className="mypage-kpi-card">
              <span>이번 달에 작성한 글</span>
              <strong>{thisMonthPostCount.toLocaleString()}<small>건</small></strong>
            </article>
          </section>

          <section className="my-secret-section">
            <div className="my-secret-header">
              <div>
                <h2>나의 비밀글</h2>
                <p>내가 작성한 비밀글을 확인할 수 있습니다.</p>
              </div>
              <input
                type="search"
                value={myPageSearch}
                onChange={(event) => setMyPageSearch(event.target.value)}
                placeholder="제목으로 검색"
                aria-label="비밀글 제목 검색"
              />
            </div>

            <div className="my-secret-list">
              {myPaginatedSecretPosts.length === 0 ? (
                <div className="my-secret-empty">검색된 비밀글이 없습니다.</div>
              ) : myPaginatedSecretPosts.map((post) => (
                <article key={post.id} className="my-secret-item">
                  <div>
                    <span className="post-badge">비밀글</span>
                    <h3>{post.title}</h3>
                  </div>
                  <div className="my-secret-meta">
                    <span>좋아요 {post.like_count ?? 0}</span>
                    <span>조회수 {post.view_count ?? 0}</span>
                    <time dateTime={post.created_at}>{new Date(post.created_at).toLocaleDateString()}</time>
                  </div>
                </article>
              ))}
            </div>

            <div className="my-secret-pagination" aria-label="비밀글 페이지 이동">
              <button type="button" onClick={() => setMyPageCurrentPage(1)} disabled={safeMyPageCurrentPage === 1}>&lt;&lt;</button>
              {myPageRange.map((pageNumber) => (
                <button
                  key={pageNumber}
                  type="button"
                  className={pageNumber === safeMyPageCurrentPage ? 'active' : ''}
                  onClick={() => setMyPageCurrentPage(pageNumber)}
                >
                  {pageNumber}
                </button>
              ))}
              <button type="button" onClick={() => setMyPageCurrentPage(myPageTotalPages)} disabled={safeMyPageCurrentPage === myPageTotalPages}>&gt;&gt;</button>
            </div>
          </section>
        </div>
      );
    }

    return (
      <div className="home-grid">
        <section className="home-panel">
          <h2>환영합니다</h2>
          <p>{user?.email ?? '로그인된 사용자'}님, 무엇을 도와드릴까요?</p>
          <p className="home-title">AI에게 무엇을 요청할까요?</p>

          <form onSubmit={handleAskQuestion} className="question-form">
            <textarea
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              rows={6}
              placeholder="예: 이 문서를 요약해 줘, 한국어로 정리해 줘"
            />

            <div
              className={`drop-zone ${dragActive ? 'active' : ''}`}
              onDragOver={(event) => {
                event.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={handleDrop}
            >
              <p>{selectedFileName ? `첨부된 파일: ${selectedFileName}` : '파일을 여기로 끌어오거나 클릭해 선택하세요.'}</p>
              <input type="file" onChange={handleFileChange} />
            </div>

            <button type="submit" disabled={loading}>
              {loading ? '처리 중...' : '질문하기'}
            </button>
          </form>
        </section>

        <section className="home-panel answer-panel">
          <h3>AI 대답:</h3>
          <p>{answer}</p>
        </section>
      </div>
    );
  };

  if (view === 'app' && canAccessApp) {
    return (
      <div className="app-shell">
        <div className="top-nav">
          <div className="brand">AI Workspace</div>
          <div className="nav-links">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.page}
                type="button"
                className={page === item.page ? 'nav-link active' : 'nav-link'}
                onClick={() => setPage(item.page)}
              >
                {item.label}
              </button>
            ))}
          </div>
          <button type="button" className="logout-button" onClick={handleLogout} disabled={loading}>
            {loading ? '처리 중...' : '로그아웃'}
          </button>
        </div>

        <div className="content-area">
          {needsVerification ? <p className="message">이메일 인증이 완료되지 않았지만 데모 모드로 앱을 계속 사용할 수 있습니다.</p> : null}
          {message ? <p className="message">{message}</p> : null}
          {renderAppContent()}
        </div>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <div className="auth-card">
        <h1>{mode === 'login' ? '로그인' : mode === 'signup' ? '회원가입' : '비밀번호 재설정'}</h1>
        <p>Supabase 기반 인증 데모</p>

        {user && needsVerification ? (
          <div className="user-box">
            <p>이메일 인증이 필요합니다.</p>
            <p>{user.email}</p>
            <button onClick={handleResendVerification} disabled={loading}>
              {loading ? '처리 중...' : '인증 메일 재전송'}
            </button>
          </div>
        ) : mode === 'reset' ? (
          <form onSubmit={handleResetPassword}>
            <label>
              이메일
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </label>
            <button type="submit" disabled={loading}>
              {loading ? '처리 중...' : '재설정 메일 보내기'}
            </button>
          </form>
        ) : user ? (
          <div className="user-box">
            <p>로그인됨: {user.email}</p>
            <button onClick={handleLogout} disabled={loading}>
              {loading ? '처리 중...' : '로그아웃'}
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
            <label>
              이메일
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </label>
            <label>
              비밀번호
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </label>
            <button type="submit" disabled={loading}>
              {loading ? '처리 중...' : mode === 'login' ? '로그인' : '회원가입'}
            </button>
          </form>
        )}

        <button type="button" onClick={enterDemoMode} style={{ marginTop: '12px' }}>
          데모 모드로 둘러보기
        </button>

        <div className="mode-switch">
          <button type="button" onClick={() => setMode('login')} className={mode === 'login' ? 'active' : ''}>
            로그인
          </button>
          <button type="button" onClick={() => setMode('signup')} className={mode === 'signup' ? 'active' : ''}>
            회원가입
          </button>
          <button type="button" onClick={() => setMode('reset')} className={mode === 'reset' ? 'active' : ''}>
            비밀번호 재설정
          </button>
        </div>

        {message ? <p className="message">{message}</p> : null}
      </div>
    </div>
  );
}

export default App;
